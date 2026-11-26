"""Application configuration.

Everything that differs between machines or deployments comes from environment
variables (or the `.env` file at the repository root). Nothing else in the
codebase reads the environment directly.
"""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent

TranscriptionProviderName = Literal["auto", "mlx", "faster_whisper", "openai", "groq"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # --- Storage -----------------------------------------------------------
    # Where the SQLite database, media files and model caches live.
    data_dir: Path = REPO_ROOT / "data"
    # Leave empty to use SQLite inside `data_dir`. Set to a Postgres URL later.
    database_url: str = ""
    storage_backend: Literal["local"] = "local"

    # --- Transcription -----------------------------------------------------
    # "auto" picks mlx-whisper on Apple Silicon and faster-whisper elsewhere.
    transcription_provider: TranscriptionProviderName = "auto"
    whisper_model: str = "large-v3"
    openai_api_key: SecretStr | None = None
    groq_api_key: SecretStr | None = None

    # --- AI explanations ---------------------------------------------------
    # ANTHROPICS_API_KEY (with an S) is accepted as a common misspelling.
    anthropic_api_key: SecretStr | None = Field(
        default=None,
        validation_alias=AliasChoices("ANTHROPIC_API_KEY", "ANTHROPICS_API_KEY"),
    )
    # The lightest current model keeps costs low; every response is cached.
    claude_model: str = "claude-haiku-5-5"

    # --- Finnish morphology (optional) -------------------------------------
    # Only needed when Voikko is installed somewhere unusual.
    voikko_library_path: str = ""
    voikko_dictionary_path: str = ""

    # --- Web ---------------------------------------------------------------
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    # --- Single-user mode --------------------------------------------------
    # Until real authentication exists, every request acts as this user.
    default_user_email: str = "local@kuuntele.invalid"

    @property
    def resolved_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        return f"sqlite:///{self.data_dir / 'kuuntele.db'}"

    @property
    def media_dir(self) -> Path:
        return self.data_dir / "media"


@lru_cache
def get_settings() -> Settings:
    return Settings()
