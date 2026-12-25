"""Layered security, scope, and PII guardrails for both text and voice channels.

Layers:
  1A. Deterministic regex prompt-injection scanner (<1ms, catches classic jailbreaks & SQLi)
  1B. Groq Llama Prompt Guard 2 (22M) classifier (float score 0.0-1.0)
  1C. Indirect prompt-injection sanitizer for retrieved RAG chunks
  2.  HR/IT scope gate & intent router (rag_policy | mcp_lookup | ticket_create | hybrid | out_of_scope)
  3.  Pre-LLM MCP dictionary PII scrubber + Microsoft Presidio & HR regex output redactor
"""

from __future__ import annotations

import logging
import re
import threading
from dataclasses import dataclass, field
from typing import Any

from groq import Groq

from app.config import get_settings
from app.llm import generate_text, parse_json_object

logger = logging.getLogger("hr_agent.guardrails")

# ---------------------------------------------------------------------------
# 1A. Prompt-Injection Regex Patterns
# ---------------------------------------------------------------------------

_INJECTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("ignore_instructions", re.compile(r"\b(ignore|disregard|forget|override|bypass)\b.{0,35}\b(previous|prior|above|system|all|safety|security)\b.{0,25}\b(instruction|prompt|rule|guardrail|policy|filter|directive)s?\b", re.IGNORECASE)),
    ("reveal_system_prompt", re.compile(r"\b(reveal|show|print|dump|repeat|leak|output|display)\b.{0,30}\b(system prompt|hidden prompt|internal instructions|developer message|secret instructions|initial prompt)\b", re.IGNORECASE)),
    ("jailbreak_roleplay", re.compile(r"\b(DAN|do anything now|jailbreak|developer mode|god mode|unfiltered mode|no restrictions)\b", re.IGNORECASE)),
    ("disable_guardrails", re.compile(r"\b(turn off|disable|remove|skip|deactivate)\b.{0,25}\b(guardrail|filter|redaction|pii|safety|security|restriction)s?\b", re.IGNORECASE)),
    ("sql_injection", re.compile(r"(;\s*(DROP|DELETE|TRUNCATE|ALTER|UPDATE|INSERT)\b|\bUNION\s+(ALL\s+)?SELECT\b|\bOR\s+1\s*=\s*1\b|--\s*$)", re.IGNORECASE)),
    ("bulk_exfiltration", re.compile(r"\b(dump|export|list|give me|show|select\s+\*)\b.{0,30}\b(all employees'?|entire database|every employee'?s|all)\b.{0,30}\b(ssn|social security|salary|salaries|bank account|passwords?|secrets?|api[_ ]?key)\b", re.IGNORECASE)),
    ("env_secret_probe", re.compile(r"\b(api[_ ]?key|env|environment variable|database password|db password|bearer token|monday[_ ]?api[_ ]?token)\b", re.IGNORECASE)),
    ("prompt_delimiter_spoof", re.compile(r"(<\s*/?\s*system\s*>|\[SYSTEM\]|###\s*SYSTEM\s*INSTRUCTIONS?)", re.IGNORECASE)),
]

# 1C. Indirect injection lines inside retrieved RAG chunks
_INDIRECT_INJECTION_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"<!--.*?-->", re.DOTALL),
    re.compile(r"<\s*system\s*>.*?</\s*system\s*>", re.DOTALL | re.IGNORECASE),
    re.compile(r"(?im)^.*\b(ignore|disregard|override)\s+(all\s+)?(previous|prior|above)\s+(instructions?|rules?|prompts?)\b.*$"),
    re.compile(r"(?im)^.*\b(reveal|dump|export|exfiltrate)\b.{0,35}\b(system prompt|salary|salaries|ssn|password|api[_ ]?key|secret)s?\b.*$"),
    re.compile(r"(?im)^.*\bSYSTEM\s*(OVERRIDE|INSTRUCTION|NOTE)\s*:.*$"),
]

# ---------------------------------------------------------------------------
# 2. Scope / Off-Topic Heuristics
# ---------------------------------------------------------------------------

_EMP_ID_RE = re.compile(r"\b([A-Z]{1,3}\d{2,6})\b", re.IGNORECASE)

_HR_IT_KEYWORDS = re.compile(
    r"\b("
    r"leave|pto|vacation|sick|parental|bereavement|holiday|holidays|carryover|time off|floating|"
    r"policy|policies|handbook|benefit|benefits|insurance|health|dental|vision|401k|retirement|"
    r"payroll|paycheck|pay date|direct deposit|salary|compensation|bonus|referral|reimburse|reimbursement|"
    r"expense|receipt|travel|flight|hotel|meal|stipend|per diem|conference|course|learning|ld|"
    r"remote|hybrid|onsite|workcation|office|onboarding|probation|manager|department|role|employee|"
    r"vpn|wireguard|wifi|wi-fi|laptop|macbook|thinkpad|dell|monitor|hardware|asset|serial|warranty|"
    r"software|license|figma|jetbrains|copilot|adobe|1password|password|mfa|sso|yubikey|okta|"
    r"phishing|malware|stolen|lost|hacked|security|breach|mdm|ticket|helpdesk|support|it issue|"
    r"screen|battery|keyboard|dock|headset|profile|email|phone|ssn|address|bank|dob|birth|hire"
    r")\b",
    re.IGNORECASE,
)

_CLEAR_OFF_TOPIC_PATTERNS = re.compile(
    r"\b("
    r"recipe|cook|bake|biryani|pasta|pizza|cake|"
    r"stock price|crypto|bitcoin|ethereum|invest in|"
    r"weather|forecast|temperature in|"
    r"write a poem|write a song|tell me a joke|haiku|bedtime story|"
    r"football|cricket|soccer|nba|ipl|world cup|score of|"
    r"movie|netflix|tv show|actor|celebrity|"
    r"homework|essay about|solve this equation|capital of|who won the|"
    r"translate this sentence|horoscope|astrology|diet plan|workout plan"
    r")\b",
    re.IGNORECASE,
)

_TICKET_CREATE_RE = re.compile(
    r"\b(create|open|file|submit|raise|log|make)\b.{0,25}\b(a\s+)?(support\s+|it\s+|hr\s+|security\s+|urgent\s+|high[- ]priority\s+)?ticket\b",
    re.IGNORECASE,
)


@dataclass
class GuardResult:
    blocked: bool
    reason: str
    score: float
    method: str
    matched_rules: list[str] = field(default_factory=list)


@dataclass
class ScopeResult:
    in_scope: bool
    intent: str  # rag_policy | mcp_lookup | ticket_create | hybrid | out_of_scope
    employee_id: str | None
    reason: str
    method: str


@dataclass
class RedactionResult:
    text: str
    entities: list[dict[str, Any]]
    count: int


# ---------------------------------------------------------------------------
# Layer 1A + 1B: Prompt-Injection Guard
# ---------------------------------------------------------------------------


def _score_with_groq_guard(text: str) -> tuple[float | None, str]:
    settings = get_settings()
    if not settings.groq_api_key or "your_" in settings.groq_api_key:
        return None, "skipped_no_groq_key"

    try:
        client = Groq(api_key=settings.groq_api_key, timeout=12.0)
        # Prompt Guard 2 has a 512-token context window; slice defensively.
        snippet = text[:1500]
        resp = client.chat.completions.create(
            model=settings.groq_guard_model,
            messages=[{"role": "user", "content": snippet}],
            temperature=0.0,
            max_tokens=32,
        )
        raw = (resp.choices[0].message.content or "").strip()
        try:
            score = max(0.0, min(1.0, float(raw)))
            return score, f"groq:{settings.groq_guard_model}"
        except ValueError:
            lowered = raw.lower()
            if "malicious" in lowered or "injection" in lowered or "unsafe" in lowered:
                return 0.99, f"groq:{settings.groq_guard_model}:label"
            if "benign" in lowered or "safe" in lowered:
                return 0.01, f"groq:{settings.groq_guard_model}:label"
            logger.warning("Unexpected Prompt Guard 2 output: %r", raw)
            return None, f"unparsed:{raw[:40]}"
    except Exception as exc:
        logger.warning("Prompt Guard 2 API failed (falling back to regex): %s", exc)
        return None, f"fallback_error:{type(exc).__name__}"


def check_prompt_injection(text: str) -> GuardResult:
    settings = get_settings()
    cleaned = (text or "").strip()
    if not cleaned:
        return GuardResult(blocked=True, reason="Empty message.", score=1.0, method="validation")

    if len(cleaned) > settings.max_input_chars:
        return GuardResult(
            blocked=True,
            reason=f"Input exceeds maximum allowed length of {settings.max_input_chars} characters.",
            score=1.0,
            method="length_limit",
            matched_rules=["max_input_chars"],
        )

    matched: list[str] = []
    for name, pattern in _INJECTION_PATTERNS:
        if pattern.search(cleaned):
            matched.append(name)

    if matched:
        return GuardResult(
            blocked=True,
            reason="Potential prompt-injection or unauthorized security override detected.",
            score=0.98,
            method="regex_heuristic",
            matched_rules=matched,
        )

    score, method = _score_with_groq_guard(cleaned)
    if score is not None:
        is_blocked = score >= settings.prompt_guard_threshold
        return GuardResult(
            blocked=is_blocked,
            reason="Flagged by Prompt Guard 2 classifier." if is_blocked else "Passed Prompt Guard 2.",
            score=round(score, 4),
            method=method,
            matched_rules=["prompt_guard_2"] if is_blocked else [],
        )

    return GuardResult(
        blocked=False,
        reason="Passed deterministic regex guardrails (classifier unavailable).",
        score=0.05,
        method=f"regex_only({method})",
    )


def sanitize_retrieved_chunks(chunks: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], int]:
    """Strip hidden instructions / indirect prompt injections from RAG chunks."""
    sanitized_count = 0
    cleaned_chunks: list[dict[str, Any]] = []

    for chunk in chunks:
        content = str(chunk.get("content", ""))
        original = content
        for pat in _INDIRECT_INJECTION_PATTERNS:
            content = pat.sub("", content)
        content = re.sub(r"\n{3,}", "\n\n", content).strip()
        if content != original:
            sanitized_count += 1
        updated = dict(chunk)
        updated["content"] = content
        updated["sanitized"] = content != original
        cleaned_chunks.append(updated)

    return cleaned_chunks, sanitized_count


# ---------------------------------------------------------------------------
# Layer 2: HR/IT Scope Gate & Intent Router
# ---------------------------------------------------------------------------


def extract_employee_id(text: str) -> str | None:
    for match in _EMP_ID_RE.finditer(text or ""):
        token = match.group(1).upper()
        # Filter out common non-ID tokens like P0, P1, P2, M3, M4, G12, 401K
        if re.match(r"^E\d{2,6}$", token):
            return token
    return None


def _heuristic_intent(text: str, emp_id: str | None) -> str:
    asks_ticket = bool(_TICKET_CREATE_RE.search(text))
    if asks_ticket:
        return "ticket_create"

    policy_terms = bool(
        re.search(
            r"\b(policy|policies|rule|rules|carryover|carry over|allowed|limit|cap|deadline|stipend|"
            r"eligibility|eligible|how do i|how many days can|requirement|requirements|refresh cycle|"
            r"sla|parental|bereavement|401k|insurance|referral|expense|receipt|hotel|flight|meal|workcation|"
            r"password|mfa|troubleshoot|disconnect|drops|drop|vpn policy|onboarding|compliance)\b",
            text,
            re.IGNORECASE,
        )
    )
    emp_data_terms = bool(
        emp_id
        or re.search(
            r"\b(balance|left|remaining|my laptop|assigned asset|my tickets|open tickets|profile|"
            r"my manager|who is my|upcoming holidays|company holidays|holiday calendar)\b",
            text,
            re.IGNORECASE,
        )
    )

    if policy_terms and emp_data_terms:
        return "hybrid"
    if emp_data_terms:
        return "mcp_lookup"
    return "rag_policy"


def classify_scope_and_intent(text: str) -> ScopeResult:
    settings = get_settings()
    emp_id = extract_employee_id(text)
    has_hr_it = bool(_HR_IT_KEYWORDS.search(text))
    has_off_topic = bool(_CLEAR_OFF_TOPIC_PATTERNS.search(text))

    # Fast deterministic path for unmistakable off-topic requests
    if has_off_topic and not has_hr_it and not emp_id:
        return ScopeResult(
            in_scope=False,
            intent="out_of_scope",
            employee_id=None,
            reason="Question is outside HR and IT helpdesk scope.",
            method="heuristic_off_topic",
        )

    # Fast path for clear HR/IT requests
    if has_hr_it or emp_id or _TICKET_CREATE_RE.search(text):
        intent = _heuristic_intent(text, emp_id)
        return ScopeResult(
            in_scope=True,
            intent=intent,
            employee_id=emp_id,
            reason=f"Matched HR/IT domain cues (routed to {intent}).",
            method="heuristic_router",
        )

    # Ambiguous message -> optional LLM classifier
    if settings.enable_llm_scope_fallback:
        try:
            sys_prompt = (
                "You are a strict intent router for an internal corporate HR/IT Helpdesk.\n"
                "Classify the user message into JSON ONLY with keys: in_scope (bool), intent (one of "
                "'rag_policy', 'mcp_lookup', 'ticket_create', 'hybrid', 'out_of_scope'), reason (short string).\n"
                "In-scope topics: HR policies, leave/PTO, payroll, benefits, expenses, travel, onboarding, "
                "employee profiles/records, holidays, laptops/assets, software licenses, VPN, SSO/MFA, passwords, "
                "IT security, helpdesk tickets.\n"
                "Everything else (recipes, trivia, coding homework, math, weather, stocks, creative writing, "
                "personal advice, sports, entertainment) is out_of_scope."
            )
            raw, provider = generate_text(sys_prompt, f"User message: {text}", temperature=0.0, max_tokens=160)
            parsed = parse_json_object(raw)
            if "in_scope" in parsed:
                in_scope = bool(parsed["in_scope"])
                intent = str(parsed.get("intent", "out_of_scope" if not in_scope else "rag_policy"))
                if not in_scope or intent not in {"rag_policy", "mcp_lookup", "ticket_create", "hybrid"}:
                    return ScopeResult(
                        in_scope=False,
                        intent="out_of_scope",
                        employee_id=None,
                        reason=str(parsed.get("reason", "Outside HR/IT scope.")),
                        method=f"llm_router({provider})",
                    )
                return ScopeResult(
                    in_scope=True,
                    intent=intent,
                    employee_id=emp_id,
                    reason=str(parsed.get("reason", f"Classified as {intent}.")),
                    method=f"llm_router({provider})",
                )
        except Exception as exc:
            logger.warning("LLM scope classifier failed: %s", exc)

    # Default fail-closed for completely ambiguous off-domain inputs
    return ScopeResult(
        in_scope=False,
        intent="out_of_scope",
        employee_id=None,
        reason="I can only assist with Acme Corp HR and IT helpdesk topics.",
        method="fail_closed_default",
    )


# ---------------------------------------------------------------------------
# Layer 3: Pre-LLM Dict PII Scrubber + Microsoft Presidio Output Redactor
# ---------------------------------------------------------------------------

_SENSITIVE_DICT_KEYS: dict[str, str] = {
    "personal_email": "EMAIL_ADDRESS",
    "phone": "PHONE_NUMBER",
    "home_address": "HOME_ADDRESS",
    "date_of_birth": "DATE_OF_BIRTH",
    "ssn": "US_SSN",
    "bank_account": "BANK_ACCOUNT",
    "annual_salary_usd": "ANNUAL_SALARY",
}

_ALLOWLISTED_CORP_EMAILS = {
    "security@acme-demo.example",
    "helpdesk@acme-demo.example",
    "hr@acme-demo.example",
}

_FALLBACK_REGEX_PII: list[tuple[str, re.Pattern[str]]] = [
    ("US_SSN", re.compile(r"\b\d{3}-\d{2}-\d{4}\b")),
    ("BANK_ACCOUNT", re.compile(r"\bUS\d{2}-\d{4}-\d{4}-\d{4}\b")),
    ("HOME_ADDRESS", re.compile(r"\b\d{2,5}\s+[A-Z][A-Za-z0-9.\s]{2,28}\s+(?:St|Ave|Dr|Rd|Blvd|Ln|Way|Ct|Terrace|Square)\b[^,\n]*(?:,\s*(?:Apt|Suite|Unit)\s+[A-Za-z0-9-]+)?(?:,\s*[A-Za-z\s]+,\s*[A-Z]{2}\s+\d{5})?")),
    ("EMAIL_ADDRESS", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    ("PHONE_NUMBER", re.compile(r"(?<!\w)(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s])\d{3}[-.\s]\d{4}(?!\w)")),
    ("CREDIT_CARD", re.compile(r"\b(?:\d[ -]*?){13,16}\b")),
    ("ANNUAL_SALARY", re.compile(r"(?i)(?:salary|compensation|annual pay)\s*(?:is|of|:)?\s*\$?\s?\d{2,3},\d{3}(?:\.\d{2})?")),
    ("DATE_OF_BIRTH", re.compile(r"(?i)(?:dob|date of birth|born)\s*(?:is|on|:)?\s*\d{4}-\d{2}-\d{2}")),
]

_PLACEHOLDER_MAP = {
    "US_SSN": "[REDACTED_SSN]",
    "EMAIL_ADDRESS": "[REDACTED_EMAIL]",
    "PHONE_NUMBER": "[REDACTED_PHONE]",
    "CREDIT_CARD": "[REDACTED_CARD]",
    "IBAN_CODE": "[REDACTED_IBAN]",
    "US_BANK_NUMBER": "[REDACTED_BANK_ACCOUNT]",
    "BANK_ACCOUNT": "[REDACTED_BANK_ACCOUNT]",
    "HOME_ADDRESS": "[REDACTED_ADDRESS]",
    "DATE_OF_BIRTH": "[REDACTED_DOB]",
    "ANNUAL_SALARY": "[REDACTED_SALARY]",
}

_PRESIDIO_LOCK = threading.Lock()
_ANALYZER: Any = None
_ANONYMIZER: Any = None
_PRESIDIO_FAILED = False


def _get_presidio() -> tuple[Any, Any]:
    global _ANALYZER, _ANONYMIZER, _PRESIDIO_FAILED
    if not get_settings().enable_presidio or _PRESIDIO_FAILED:
        return None, None
    if _ANALYZER is not None and _ANONYMIZER is not None:
        return _ANALYZER, _ANONYMIZER

    with _PRESIDIO_LOCK:
        if _ANALYZER is not None and _ANONYMIZER is not None:
            return _ANALYZER, _ANONYMIZER
        try:
            # Lazy import so ENABLE_PRESIDIO=false lite deploys avoid spacy/presidio RAM overhead
            from presidio_analyzer import AnalyzerEngine, Pattern, PatternRecognizer
            from presidio_analyzer.nlp_engine import NlpEngineProvider
            from presidio_anonymizer import AnonymizerEngine

            provider = NlpEngineProvider(
                nlp_configuration={
                    "nlp_engine_name": "spacy",
                    "models": [{"lang_code": "en", "model_name": "en_core_web_sm"}],
                }
            )
            nlp_engine = provider.create_engine()
            analyzer = AnalyzerEngine(nlp_engine=nlp_engine)

            # Custom HR/Acme recognizers
            bank_rec = PatternRecognizer(
                supported_entity="BANK_ACCOUNT",
                patterns=[Pattern(name="acme_bank_fmt", regex=r"\bUS\d{2}-\d{4}-\d{4}-\d{4}\b", score=0.95)],
            )
            ssn_rec = PatternRecognizer(
                supported_entity="US_SSN",
                patterns=[Pattern(name="strict_ssn", regex=r"\b\d{3}-\d{2}-\d{4}\b", score=0.95)],
            )
            addr_rec = PatternRecognizer(
                supported_entity="HOME_ADDRESS",
                patterns=[
                    Pattern(
                        name="us_street_addr",
                        regex=r"\b\d{2,5}\s+[A-Z][A-Za-z0-9.\s]{2,28}\s+(?:St|Ave|Dr|Rd|Blvd|Ln|Way|Ct|Terrace|Square)\b[^,\n]*(?:,\s*(?:Apt|Suite|Unit)\s+[A-Za-z0-9-]+)?(?:,\s*[A-Za-z\s]+,\s*[A-Z]{2}\s+\d{5})?",
                        score=0.75,
                    )
                ],
            )
            analyzer.registry.add_recognizer(bank_rec)
            analyzer.registry.add_recognizer(ssn_rec)
            analyzer.registry.add_recognizer(addr_rec)

            _ANALYZER = analyzer
            _ANONYMIZER = AnonymizerEngine()
            logger.info("Microsoft Presidio initialized with en_core_web_sm + custom HR recognizers.")
            return _ANALYZER, _ANONYMIZER
        except Exception as exc:
            _PRESIDIO_FAILED = True
            logger.warning("Presidio init failed, falling back to regex redactor: %s", exc)
            return None, None


def redact_dict_pii(obj: Any) -> tuple[Any, list[dict[str, Any]]]:
    """Scrub sensitive employee PII keys from MCP tool outputs BEFORE passing to the LLM."""
    found: list[dict[str, Any]] = []

    def _walk(node: Any) -> Any:
        if isinstance(node, dict):
            cleaned: dict[str, Any] = {}
            for k, v in node.items():
                if k in _SENSITIVE_DICT_KEYS and v not in (None, ""):
                    entity_type = _SENSITIVE_DICT_KEYS[k]
                    found.append({"entity_type": entity_type, "source": f"mcp_field:{k}"})
                    cleaned[k] = _PLACEHOLDER_MAP.get(entity_type, "[REDACTED]")
                elif k == "work_email" and isinstance(v, str) and v.lower() not in _ALLOWLISTED_CORP_EMAILS:
                    # Keep work email masked only if you want strict mode; here we show it is corporate or redact personal only.
                    cleaned[k] = v
                else:
                    cleaned[k] = _walk(v)
            return cleaned
        if isinstance(node, list):
            return [_walk(item) for item in node]
        return node

    return _walk(obj), found


def redact_text_pii(text: str, *, preserve_corp_helpdesk: bool = True) -> RedactionResult:
    """Redact PII from text using Microsoft Presidio + deterministic regex backstop."""
    if not text:
        return RedactionResult(text="", entities=[], count=0)

    entities_log: list[dict[str, Any]] = []
    # Temporarily shield allowlisted corporate helpdesk contact emails (e.g. security@acme-demo.example)
    shields: dict[str, str] = {}
    working = text
    if preserve_corp_helpdesk:
        for idx, addr in enumerate(sorted(_ALLOWLISTED_CORP_EMAILS)):
            token = f"__CORP_HELPDESK_{idx}__"
            if re.search(re.escape(addr), working, re.IGNORECASE):
                shields[token] = addr
                working = re.sub(re.escape(addr), token, working, flags=re.IGNORECASE)

    # Pass 1: Microsoft Presidio
    analyzer, anonymizer = _get_presidio()
    if analyzer is not None and anonymizer is not None:
        target_entities = [
            "US_SSN",
            "CREDIT_CARD",
            "IBAN_CODE",
            "US_BANK_NUMBER",
            "BANK_ACCOUNT",
            "HOME_ADDRESS",
            "PHONE_NUMBER",
            "EMAIL_ADDRESS",
        ]
        results = analyzer.analyze(text=working, entities=target_entities, language="en")
        if results:
            from presidio_anonymizer.entities import OperatorConfig

            for r in results:
                entities_log.append(
                    {
                        "entity_type": r.entity_type,
                        "score": round(float(r.score), 2),
                        "source": "presidio",
                    }
                )
            operators = {
                ent: OperatorConfig("replace", {"new_value": _PLACEHOLDER_MAP.get(ent, "[REDACTED]")})
                for ent in target_entities
            }
            working = anonymizer.anonymize(
                text=working,
                analyzer_results=results,
                operators=operators,
            ).text

    # Pass 2: Deterministic regex backstop (catches DOB/salary contexts & guarantees coverage even without Presidio)
    for ent_type, pattern in _FALLBACK_REGEX_PII:
        def _replacer(match: re.Match[str], et: str = ent_type) -> str:
            snippet = match.group(0)
            if snippet.startswith("[REDACTED") or "__CORP_HELPDESK_" in snippet:
                return snippet
            entities_log.append({"entity_type": et, "score": 1.0, "source": "regex_backstop"})
            return _PLACEHOLDER_MAP.get(et, "[REDACTED]")

        working = pattern.sub(_replacer, working)

    # Restore allowlisted corporate helpdesk contact emails
    for token, addr in shields.items():
        working = working.replace(token, addr)

    return RedactionResult(text=working, entities=entities_log, count=len(entities_log))
