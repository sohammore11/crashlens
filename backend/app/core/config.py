from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "CrashLens API"
    app_version: str = "1.0.0"
    environment: str = "development"
    log_level: str = "INFO"

    database_url: str = "sqlite:///./crashlens.db"
    redis_url: str = ""

    # LLM settings: "mock" | "groq" | "openai" | "gemini" | "ollama"
    llm_provider: str = "mock"
    llm_api_key: str = ""
    llm_model: str = "llama-3.3-70b-versatile"
    llm_base_url: str = ""

    github_token: str = ""
    default_github_repo: str = ""

    discord_webhook_url: str = ""
    slack_webhook_url: str = ""

    cluster_similarity_threshold: float = 0.78
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000", "*"]


@lru_cache
def get_settings() -> Settings:
    return Settings()
