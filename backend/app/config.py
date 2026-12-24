from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # LLM + STT + Guard (Groq primary)
    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"
    groq_fallback_model: str = "qwen/qwen3.8-27b"
    groq_guard_model: str = "meta-llama/llama-prompt-guard-2-22m"
    groq_whisper_model: str = "whisper-large-v3-turbo"

    # LLM fallback (Gemini free tier)
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.8-flash"

    # TTS (free edge-tts)
    tts_provider: str = "edge"
    edge_tts_voice: str = "en-US-AriaNeural"

    # Postgres admin connection (RAG policy_chunks + audit_logs only; employee reads go via MCP!)
    postgres_host: str = "postgres"
    postgres_port: int = 5432
    postgres_db: str = "hr_helpdesk"
    postgres_user: str = "hr_admin"
    postgres_password: str = "hr_admin_local_dev_pw"

    # Standalone FastMCP server URL
    mcp_server_url: str = "http://mcp-server:8001/mcp"

    # RAG settings
    policies_dir: str = "/app/data/policies"
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    rag_top_k: int = 5
    rag_min_vector_score: float = 0.52

    # Guardrail thresholds
    prompt_guard_threshold: float = 0.50
    max_input_chars: int = 2000
    enable_llm_scope_fallback: bool = True

    @property
    def db_dsn(self) -> str:
        return (
            f"host={self.postgres_host} "
            f"port={self.postgres_port} "
            f"dbname={self.postgres_db} "
            f"user={self.postgres_user} "
            f"password={self.postgres_password}"
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
