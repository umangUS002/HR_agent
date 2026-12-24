"""Free voice I/O: Groq whisper-large-v3-turbo (STT) + edge-tts (TTS).

Note: Spoken transcripts flow through the exact same LangGraph guardrails as text,
and TTS only ever speaks the already PII-redacted final reply.
"""

from __future__ import annotations

import logging
import re

import edge_tts
from groq import Groq

from app.config import get_settings

logger = logging.getLogger("hr_agent.voice")

_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_SOURCE_TAG_RE = re.compile(r"\[Source:[^\]]+\]", re.IGNORECASE)
_CODE_BLOCK_RE = re.compile(r"```.*?```", re.DOTALL)


def clean_for_speech(text: str, max_chars: int = 900) -> str:
    """Strip markdown formatting and bracketed citation tags for natural spoken audio."""
    s = _CODE_BLOCK_RE.sub("", text or "")
    s = _SOURCE_TAG_RE.sub("", s)
    s = _MD_LINK_RE.sub(r"\1", s)
    s = re.sub(r"[*_`#>-]+", " ", s)
    s = s.replace("[REDACTED_SSN]", "redacted SSN")
    s = s.replace("[REDACTED_EMAIL]", "redacted email")
    s = s.replace("[REDACTED_PHONE]", "redacted phone number")
    s = s.replace("[REDACTED_BANK_ACCOUNT]", "redacted bank account")
    s = s.replace("[REDACTED_ADDRESS]", "redacted address")
    s = s.replace("[REDACTED_SALARY]", "redacted salary")
    s = s.replace("[REDACTED_DOB]", "redacted date of birth")
    s = re.sub(r"\s{2,}", " ", s).strip()
    if len(s) > max_chars:
        s = s[:max_chars].rsplit(" ", 1)[0] + "..."
    return s


def transcribe_audio(audio_bytes: bytes, filename: str = "recording.webm") -> str:
    """Transcribe spoken audio bytes using Groq's free whisper-large-v3-turbo."""
    settings = get_settings()
    if not settings.groq_api_key or "your_" in settings.groq_api_key:
        raise RuntimeError(
            "GROQ_API_KEY is required for Whisper speech-to-text. Add it to your .env file."
        )
    if not audio_bytes:
        raise ValueError("Empty audio upload received.")

    client = Groq(api_key=settings.groq_api_key, timeout=30.0)
    transcript = client.audio.transcriptions.create(
        file=(filename, audio_bytes),
        model=settings.groq_whisper_model,
        response_format="json",
        language="en",
    )
    text = (getattr(transcript, "text", None) or "").strip()
    logger.info("Transcribed %d bytes -> %d chars via %s", len(audio_bytes), len(text), settings.groq_whisper_model)
    return text


async def synthesize_speech(text: str) -> bytes:
    """Generate MP3 audio bytes using free edge-tts (zero API key required)."""
    settings = get_settings()
    spoken = clean_for_speech(text)
    if not spoken:
        spoken = "I have completed your request."

    communicate = edge_tts.Communicate(spoken, voice=settings.edge_tts_voice)
    chunks: list[bytes] = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio":
            data = chunk.get("data")
            if data:
                chunks.append(data)

    audio = b"".join(chunks)
    if not audio:
        raise RuntimeError("edge-tts returned empty audio stream.")
    return audio
