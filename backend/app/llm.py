"""LLM provider layer: Groq primary -> Groq secondary -> Gemini free-tier fallback."""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_groq import ChatGroq

from app.config import get_settings

logger = logging.getLogger("hr_agent.llm")

_THINK_TAG_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_CODE_FENCE_RE = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)


def _extract_text(content: Any) -> str:
    if isinstance(content, str):
        text = content
    elif isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and "text" in item:
                parts.append(str(item["text"]))
        text = "\n".join(parts)
    else:
        text = str(content or "")
    text = _THINK_TAG_RE.sub("", text).strip()
    return text


def _build_candidates(temperature: float, max_tokens: int) -> list[tuple[str, Any]]:
    settings = get_settings()
    candidates: list[tuple[str, Any]] = []

    if settings.groq_api_key and "your_" not in settings.groq_api_key:
        candidates.append(
            (
                f"groq:{settings.groq_model}",
                ChatGroq(
                    api_key=settings.groq_api_key,
                    model=settings.groq_model,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    timeout=25,
                    max_retries=1,
                ),
            )
        )
        if settings.groq_fallback_model and settings.groq_fallback_model != settings.groq_model:
            candidates.append(
                (
                    f"groq:{settings.groq_fallback_model}",
                    ChatGroq(
                        api_key=settings.groq_api_key,
                        model=settings.groq_fallback_model,
                        temperature=temperature,
                        max_tokens=max_tokens,
                        timeout=25,
                        max_retries=1,
                    ),
                )
            )

    if settings.gemini_api_key and "your_" not in settings.gemini_api_key:
        candidates.append(
            (
                f"gemini:{settings.gemini_model}",
                ChatGoogleGenerativeAI(
                    google_api_key=settings.gemini_api_key,
                    model=settings.gemini_model,
                    temperature=temperature,
                    max_output_tokens=max_tokens,
                    timeout=25,
                    max_retries=1,
                ),
            )
        )

    return candidates


def generate_text(
    system_prompt: str,
    user_prompt: str,
    *,
    temperature: float = 0.1,
    max_tokens: int = 700,
) -> tuple[str, str]:
    """Invoke Groq primary with automatic fallback to Gemini.

    Returns (text, provider_label). Raises RuntimeError if no provider succeeds.
    """
    candidates = _build_candidates(temperature=temperature, max_tokens=max_tokens)
    if not candidates:
        raise RuntimeError(
            "No LLM API keys configured. Set GROQ_API_KEY and/or GEMINI_API_KEY in your .env file."
        )

    messages = [SystemMessage(content=system_prompt), HumanMessage(content=user_prompt)]
    errors: list[str] = []

    for label, llm in candidates:
        try:
            response = llm.invoke(messages)
            text = _extract_text(response.content)
            if text:
                return text, label
            errors.append(f"{label}: empty response")
        except Exception as exc:
            logger.warning("LLM candidate %s failed: %s", label, exc)
            errors.append(f"{label}: {exc}")

    raise RuntimeError(f"All LLM providers failed: {' | '.join(errors)}")


def parse_json_object(raw: str) -> dict[str, Any]:
    """Robustly parse a JSON object from an LLM completion."""
    cleaned = raw.strip()
    fence = _CODE_FENCE_RE.search(cleaned)
    if fence:
        cleaned = fence.group(1).strip()

    try:
        data = json.loads(cleaned)
        if isinstance(data, dict):
            return data
    except json.JSONDecodeError:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        try:
            data = json.loads(cleaned[start : end + 1])
            if isinstance(data, dict):
                return data
        except json.JSONDecodeError:
            pass

    return {}


def has_llm_keys() -> dict[str, bool]:
    settings = get_settings()
    return {
        "groq": bool(settings.groq_api_key and "your_" not in settings.groq_api_key),
        "gemini": bool(settings.gemini_api_key and "your_" not in settings.gemini_api_key),
    }
