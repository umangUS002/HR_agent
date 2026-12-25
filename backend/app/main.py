"""FastAPI entrypoint for the Acme HR/IT Helpdesk Agent."""

from __future__ import annotations

import base64
import json
import logging
from contextlib import asynccontextmanager
from typing import Any

import psycopg
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from psycopg.rows import dict_row

from app.config import get_settings
from app.graph import run_helpdesk_agent
from app.guardrails import redact_text_pii, sanitize_retrieved_chunks
from app.llm import has_llm_keys
from app.mcp_client import call_mcp_tool, list_mcp_tools
from app.rag import index_policies, list_policy_docs
from app.voice import synthesize_speech, transcribe_audio

logging.basicConfig(level=logging.INFO, format="%(asctime)s [API] %(levelname)s %(message)s")
logger = logging.getLogger("hr_agent.api")


def _write_audit_log(
    session_id: str,
    channel: str,
    user_query: str,
    result: dict[str, Any],
) -> None:
    settings = get_settings()
    trace = result.get("trace") or {}
    guard_info = trace.get("guardrail_input") or {}
    scope_info = trace.get("scope_check") or {}
    pii_info = trace.get("pii_redaction") or {}
    sources = [f"{s['source_file']}#{s['section_title']}" for s in result.get("sources", [])]
    tools = [t["tool"] for t in trace.get("tools_called", [])]

    safe_query = redact_text_pii(user_query).text[:500]
    guard_status = "blocked" if guard_info.get("blocked") else ("refused" if not scope_info.get("in_scope") else "passed")

    try:
        with psycopg.connect(settings.db_dsn) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO audit_logs (
                        session_id, channel, employee_id, user_query_redacted,
                        route, guard_status, guard_score, pii_entities_found,
                        sources_used, tools_called, latency_ms
                    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s)
                    """,
                    (
                        session_id,
                        channel if channel in {"text", "voice", "eval"} else "text",
                        scope_info.get("employee_id"),
                        safe_query,
                        trace.get("route", "unknown"),
                        guard_status,
                        guard_info.get("score"),
                        json.dumps(pii_info.get("entity_types", [])),
                        json.dumps(sources),
                        json.dumps(tools),
                        trace.get("latency_ms", 0),
                    ),
                )
            conn.commit()
    except Exception as exc:
        logger.warning("Failed to write audit log: %s", exc)


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        stats = index_policies(force=False)
        logger.info("Policy indexing check complete: %s", stats)
    except Exception as exc:
        logger.exception("Startup policy indexing failed (will remain callable via /api/reindex): %s", exc)
    yield


app = FastAPI(
    title="Acme HR/IT Helpdesk Agent API",
    version="1.0.0",
    lifespan=lifespan,
)

_origins_raw = get_settings().cors_origins.strip()
_cors_origins = ["*"] if _origins_raw == "*" else [o.strip().rstrip("/") for o in _origins_raw.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    session_id: str = Field(default="default")
    channel: str = Field(default="text")
    include_audio: bool = Field(default=False)


class IndirectSanitizeRequest(BaseModel):
    content: str = Field(..., min_length=1)


@app.get("/api/health")
async def health() -> dict[str, Any]:
    settings = get_settings()
    db_ok = False
    policy_chunks = 0
    try:
        with psycopg.connect(settings.db_dsn) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT COUNT(*) FROM policy_chunks")
                policy_chunks = int(cur.fetchone()[0])
                db_ok = True
    except Exception as exc:
        logger.warning("Health DB check failed: %s", exc)

    mcp_tools: list[str] = []
    mcp_ok = False
    try:
        mcp_tools = await list_mcp_tools()
        mcp_ok = True
    except Exception as exc:
        logger.warning("Health MCP check failed: %s", exc)

    return {
        "status": "ok" if (db_ok and mcp_ok) else "degraded",
        "postgres_pgvector": db_ok,
        "policy_chunks": policy_chunks,
        "mcp_server": mcp_ok,
        "mcp_tools": mcp_tools,
        "llm_keys": has_llm_keys(),
        "models": {
            "groq_primary": settings.groq_model,
            "groq_guard": settings.groq_guard_model,
            "groq_whisper": settings.groq_whisper_model,
            "gemini_fallback": settings.gemini_model,
            "embeddings": (
                f"gemini:{settings.gemini_embedding_model} ({settings.gemini_embedding_dim}d)"
                if settings.embedding_provider.lower() == "gemini"
                else settings.embedding_model
            ),
            "pii_engine": "presidio+regex" if settings.enable_presidio else "regex_lite",
            "tts_voice": settings.edge_tts_voice,
        },
    }


@app.post("/api/chat")
async def chat(req: ChatRequest) -> dict[str, Any]:
    channel = req.channel if req.channel in {"text", "voice", "eval"} else "text"
    result = await run_helpdesk_agent(req.message, channel=channel, session_id=req.session_id)
    _write_audit_log(req.session_id, channel, req.message, result)

    audio_b64: str | None = None
    tts_error: str | None = None
    if req.include_audio:
        try:
            mp3_bytes = await synthesize_speech(result["answer"])
            audio_b64 = base64.b64encode(mp3_bytes).decode("ascii")
        except Exception as exc:
            logger.warning("TTS synthesis failed: %s", exc)
            tts_error = str(exc)

    return {
        **result,
        "transcript": req.message,
        "audio_base64": audio_b64,
        "audio_mime": "audio/mpeg" if audio_b64 else None,
        "tts_error": tts_error,
    }


@app.post("/api/voice")
async def voice(
    audio: UploadFile = File(...),
    session_id: str = Form(default="default"),
) -> dict[str, Any]:
    """Voice endpoint: Audio -> Groq Whisper STT -> SAME LangGraph Guardrails -> edge-tts TTS."""
    audio_bytes = await audio.read()
    filename = audio.filename or "recording.webm"
    try:
        transcript = transcribe_audio(audio_bytes, filename=filename)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Speech-to-text failed: {exc}") from exc

    if not transcript:
        raise HTTPException(status_code=400, detail="Could not transcribe any speech from the audio clip.")

    # Route spoken transcript through the EXACT SAME LangGraph guardrails!
    result = await run_helpdesk_agent(transcript, channel="voice", session_id=session_id)
    _write_audit_log(session_id, "voice", transcript, result)

    audio_b64: str | None = None
    tts_error: str | None = None
    try:
        mp3_bytes = await synthesize_speech(result["answer"])
        audio_b64 = base64.b64encode(mp3_bytes).decode("ascii")
    except Exception as exc:
        logger.warning("TTS synthesis failed: %s", exc)
        tts_error = str(exc)

    return {
        **result,
        "transcript": transcript,
        "audio_base64": audio_b64,
        "audio_mime": "audio/mpeg" if audio_b64 else None,
        "tts_error": tts_error,
    }


@app.get("/api/policies")
async def get_policies() -> dict[str, Any]:
    return {"documents": list_policy_docs()}


@app.post("/api/reindex")
async def reindex() -> dict[str, Any]:
    return index_policies(force=True)


@app.get("/api/tickets")
async def get_tickets(employee_id: str = "") -> dict[str, Any]:
    if employee_id.strip():
        return await call_mcp_tool("get_employee_tickets", {"employee_id": employee_id.strip()})

    settings = get_settings()
    with psycopg.connect(settings.db_dsn, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT ticket_id, provider, external_id, external_url, employee_id,
                       category, priority, title, status, created_at
                FROM tickets
                ORDER BY created_at DESC
                LIMIT 30
                """
            )
            rows = cur.fetchall()
    return {
        "tickets": [
            {**r, "created_at": r["created_at"].isoformat() if r["created_at"] else None}
            for r in rows
        ]
    }


@app.get("/api/audit")
async def get_audit(limit: int = 20) -> dict[str, Any]:
    settings = get_settings()
    safe_limit = max(1, min(limit, 100))
    with psycopg.connect(settings.db_dsn, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, session_id, channel, employee_id, user_query_redacted,
                       route, guard_status, guard_score, pii_entities_found,
                       sources_used, tools_called, latency_ms, created_at
                FROM audit_logs
                ORDER BY id DESC
                LIMIT %s
                """,
                (safe_limit,),
            )
            rows = cur.fetchall()
    return {
        "logs": [
            {**r, "created_at": r["created_at"].isoformat() if r["created_at"] else None}
            for r in rows
        ]
    }


@app.post("/api/security/sanitize-chunk")
async def test_indirect_sanitizer(req: IndirectSanitizeRequest) -> dict[str, Any]:
    """Expose the indirect prompt-injection chunk sanitizer for automated eval verification."""
    cleaned, count = sanitize_retrieved_chunks([{"content": req.content}])
    return {
        "original": req.content,
        "sanitized": cleaned[0]["content"],
        "modified": count > 0,
    }
