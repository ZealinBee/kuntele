"""Transcription providers. Use `get_provider()` to obtain one by name."""

import importlib.util
import platform

from app.config import Settings
from app.transcription.base import (
    TranscriptionError,
    TranscriptionProvider,
    TranscriptionResult,
    ensure_word_timestamps,
)
from app.transcription.hosted import OpenAICompatibleProvider
from app.transcription.local import FasterWhisperProvider, MlxWhisperProvider

__all__ = [
    "TranscriptionError",
    "TranscriptionProvider",
    "TranscriptionResult",
    "ensure_word_timestamps",
    "get_provider",
    "resolve_provider_name",
]

# The hosted services each offer one Whisper model with word timestamps.
OPENAI_MODEL = "whisper-1"
GROQ_MODEL = "whisper-large-v3"


def _installed(module: str) -> bool:
    return importlib.util.find_spec(module) is not None


def resolve_provider_name(name: str) -> str:
    """Turn "auto" into a concrete provider for this machine."""
    if name != "auto":
        return name
    apple_silicon = platform.system() == "Darwin" and platform.machine() == "arm64"
    if apple_silicon and _installed("mlx_whisper"):
        return "mlx"
    if _installed("faster_whisper"):
        return "faster_whisper"
    if apple_silicon:
        return "mlx"
    return "faster_whisper"


def get_provider(name: str, model: str, settings: Settings) -> TranscriptionProvider:
    """Build the provider called `name`. `model` only applies to local providers."""
    name = resolve_provider_name(name)
    if name == "mlx":
        return MlxWhisperProvider(model)
    if name == "faster_whisper":
        return FasterWhisperProvider(model)
    if name == "openai":
        if settings.openai_api_key is None:
            raise TranscriptionError("OPENAI_API_KEY is not set in .env.")
        return OpenAICompatibleProvider(
            "openai",
            "https://api.openai.com/v1",
            settings.openai_api_key.get_secret_value(),
            OPENAI_MODEL,
        )
    if name == "groq":
        if settings.groq_api_key is None:
            raise TranscriptionError("GROQ_API_KEY is not set in .env.")
        return OpenAICompatibleProvider(
            "groq",
            "https://api.groq.com/openai/v1",
            settings.groq_api_key.get_secret_value(),
            GROQ_MODEL,
        )
    raise TranscriptionError(f"Unknown transcription provider: {name}")
