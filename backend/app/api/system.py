"""Health check and a report of which optional tools are available."""

import importlib.util
import platform
import shutil

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from app import __version__
from app.deps import SessionDep, SettingsDep

router = APIRouter(tags=["system"])


class Health(BaseModel):
    status: str
    version: str


class SystemStatus(BaseModel):
    """What is installed and configured. Never includes the keys themselves."""

    version: str
    apple_silicon: bool
    ffmpeg: bool
    yt_dlp: bool
    voikko: bool
    mlx_whisper: bool
    faster_whisper: bool
    anthropic_key: bool
    openai_key: bool
    groq_key: bool
    claude_model: str


def _module_available(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def voikko_available() -> bool:
    """True when both the Voikko library and a Finnish dictionary can be loaded."""
    if not _module_available("libvoikko"):
        return False
    try:
        import libvoikko

        libvoikko.Voikko("fi").terminate()
    except Exception:
        return False
    return True


@router.get("/health", response_model=Health)
def health(session: SessionDep) -> Health:
    session.exec(text("SELECT 1"))
    return Health(status="ok", version=__version__)


@router.get("/system/status", response_model=SystemStatus)
def system_status(settings: SettingsDep) -> SystemStatus:
    return SystemStatus(
        version=__version__,
        apple_silicon=platform.system() == "Darwin" and platform.machine() == "arm64",
        ffmpeg=shutil.which("ffmpeg") is not None,
        yt_dlp=shutil.which("yt-dlp") is not None or _module_available("yt_dlp"),
        voikko=voikko_available(),
        mlx_whisper=_module_available("mlx_whisper"),
        faster_whisper=_module_available("faster_whisper"),
        anthropic_key=settings.anthropic_api_key is not None,
        openai_key=settings.openai_api_key is not None,
        groq_key=settings.groq_api_key is not None,
        claude_model=settings.claude_model,
    )
