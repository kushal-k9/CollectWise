from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ProviderChoice = Literal["auto", "groq", "kokoro", "mock"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    database_url: str = "postgresql+asyncpg://collectwise:collectwise@localhost:5432/collectwise"
    redis_url: str = "redis://localhost:6379/0"

    jwt_secret: str = Field(default="change-me-in-production", min_length=16)
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 15
    refresh_token_days: int = 14
    cookie_secure: bool = False
    cors_origins: str = "http://localhost:5173"

    rate_limit_enabled: bool = True
    # Public demo deployments only: allows the demo seed to run in production.
    seed_demo: bool = False

    # AI providers. "auto" picks the real provider when it is configured and the mock otherwise.
    llm_provider: ProviderChoice = "auto"
    stt_provider: ProviderChoice = "auto"
    tts_provider: ProviderChoice = "auto"

    groq_api_key: str = ""
    groq_llm_model: str = "openai/gpt-oss-120b"
    # Used when the main model is rate limited. Empty disables the fallback.
    groq_llm_fallback_model: str = "openai/gpt-oss-20b"
    groq_reasoning_effort: str = "low"
    # Longest the agent will wait out a rate limit before giving up on the turn.
    llm_rate_limit_wait_seconds: float = 20
    groq_stt_model: str = "whisper-large-v3"

    kokoro_base_url: str = ""
    kokoro_voice: str = "af_heart"
    kokoro_format: str = "mp3"

    stt_timeout_seconds: float = 20
    llm_timeout_seconds: float = 30
    tts_timeout_seconds: float = 20
    provider_max_retries: int = 2

    @field_validator("database_url")
    @classmethod
    def _use_asyncpg_driver(cls, value: str) -> str:
        # Managed hosts such as Render hand out postgres:// or postgresql:// URLs.
        for prefix in ("postgres://", "postgresql://"):
            if value.startswith(prefix):
                return "postgresql+asyncpg://" + value[len(prefix) :]
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
