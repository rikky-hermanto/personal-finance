from pathlib import Path
import re
from typing import Literal
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.providers.registry import get_vendor

_ENV_FILE = Path(__file__).parent.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(_ENV_FILE), env_file_encoding="utf-8", extra="ignore")

    ai_provider: str = "gemini"        # any name registered in app/providers/vendors
    ai_api_key: str = ""               # wins over the active vendor's own key variable
    ai_base_url: str = ""              # openai_compatible, proxies, regional endpoints

    # Residual /categorize backend. This is independent from AI_PROVIDER so
    # extraction, suggestions, and advisors keep their configured provider.
    categorization_backend: Literal["llm", "jev"] = "llm"
    typesafe_api_key: str = ""
    jev_model: str = "jev-1.13.0"
    jev_acceptance_threshold: float | None = Field(default=None, gt=0.0, le=1.0)
    jev_timeout_seconds: float = Field(default=5.0, gt=0.0, le=30.0)

    # Only the active provider's key is required — the others can stay empty
    gemini_api_key: str = ""
    anthropic_api_key: str = ""

    # Model name — set a sensible default per provider, override via env var
    ai_model: str = "gemini-3.5-flash-lite"

    log_level: str = "INFO"
    cashflow_pilot_enabled: bool = False
    internal_api_key: str = ""
    # PF-S15: owner-scoped chat/RAG routes (/ask, /search, ...) and the Phase 2 agents.
    # Each reopens behind its own flag so a rollback is a config change.
    ai_chat_enabled: bool = False
    ai_agents_enabled: bool = False
    # HMAC key for the X-Pf-Owner-Token the .NET API signs per request. Separate from
    # internal_api_key so holding the key alone can't choose which user to act as.
    owner_signing_secret: str = ""
    cors_origins: list[str] = ["http://localhost:7208", "http://localhost:8080"]
    otel_exporter_otlp_endpoint: str = "http://localhost:4317"
    otel_service_name: str = "ai-service"
    # PF-156: false where no OTLP collector runs (Cloud Run); the local default stays on.
    otel_enabled: bool = True
    # PF-156: the MCP SSE sub-app (/mcp) reads owner transactions. Off unless explicitly
    # enabled, and when on it still requires the internal API key.
    mcp_enabled: bool = False
    # PF-156: the Docker image bakes the reranker model here; /tmp on Cloud Run lives in RAM.
    flashrank_cache_dir: str = "/tmp/flashrank"

    # Langfuse — AI observability. Traces hold prompt and response text (PF-149).
    # LANGFUSE_ENABLED=false turns tracing off without removing the keys.
    langfuse_enabled: bool = True
    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""
    langfuse_host: str = "https://cloud.langfuse.com"

    # Embedding provider — separate from AI_PROVIDER (extraction vs. embedding are independent)
    # openai → text-embedding-3-small (requires OPENAI_API_KEY)
    # gemini → gemini-embedding-001  (requires GEMINI_API_KEY, free tier)
    embedding_provider: str = "gemini"

    # OpenAI key (embeddings when EMBEDDING_PROVIDER=openai)
    openai_api_key: str = ""

    # Embedding model override — empty string = use per-provider default
    # openai default: text-embedding-3-small
    # gemini default: gemini-embedding-001
    embedding_model: str = ""

    # Direct Postgres URL for asyncpg (pgvector operations bypass PostgREST)
    # Local Supabase: postgresql://postgres:postgres@127.0.0.1:54322/postgres  commit-skill:allow
    # Supabase Cloud: from Project Settings → Database → Connection string → URI
    database_url: str = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"  # commit-skill:allow (local Supabase default)

    # .NET API base URL — Chapter 8 advisor tools fetch pyramid/cashflow/net worth
    # data over HTTP rather than querying Postgres directly (see app/agents/advisor_tools.py)
    net_api_base_url: str = "http://localhost:7208"

    def validate_provider_key(self) -> None:
        vendor = get_vendor(self.ai_provider)      # an unknown name stops startup
        if not vendor.api_key(self):
            print(f"WARNING: {vendor.api_key_env} is not set. AI features will fail.")
        if vendor.requires_base_url and not vendor.base_url(self):
            raise ValueError(f"AI_BASE_URL is required for AI_PROVIDER={vendor.name}")

    def validate_embedding_provider_key(self) -> None:
        vendor = get_vendor(self.embedding_provider, setting="EMBEDDING_PROVIDER")
        if not vendor.vendor_key(self):
            print(f"WARNING: EMBEDDING_PROVIDER={vendor.name} but {vendor.api_key_env} "
                  "is not set. Embedding features will fail.")

    def validate_categorization_backend(self) -> None:
        if self.categorization_backend != "jev":
            return
        if not self.typesafe_api_key.strip():
            raise ValueError("TYPESAFE_API_KEY is required when CATEGORIZATION_BACKEND=jev")
        if self.jev_acceptance_threshold is None:
            raise ValueError(
                "JEV_ACCEPTANCE_THRESHOLD is required when CATEGORIZATION_BACKEND=jev"
            )
        if re.fullmatch(r"jev-\d+\.\d+\.\d+", self.jev_model.strip()) is None:
            raise ValueError(
                "JEV_MODEL must be a pinned version such as jev-1.13.0 when "
                "CATEGORIZATION_BACKEND=jev"
            )



settings = Settings()
settings.validate_provider_key()
settings.validate_embedding_provider_key()
