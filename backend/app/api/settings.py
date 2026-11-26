"""User settings: read and update."""

from datetime import date
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.config import TranscriptionProviderName
from app.deps import CurrentUser, SessionDep
from app.models import UserSettings
from app.models.base import utcnow

router = APIRouter(prefix="/settings", tags=["settings"])

PlaybackSpeed = Literal[0.75, 0.85, 1.0, 1.15, 1.25]
Theme = Literal["system", "light", "dark"]


class SettingsRead(BaseModel):
    transcription_provider: str
    whisper_model: str
    playback_speed: float
    review_accuracy_threshold: float
    extensive_target_pct: int
    test_date: date
    theme: str


class SettingsUpdate(BaseModel):
    """Every field is optional; only the ones sent are changed."""

    transcription_provider: TranscriptionProviderName | None = None
    whisper_model: str | None = Field(default=None, min_length=1, max_length=64)
    playback_speed: PlaybackSpeed | None = None
    review_accuracy_threshold: float | None = Field(default=None, ge=0.5, le=1.0)
    extensive_target_pct: int | None = Field(default=None, ge=0, le=100)
    test_date: date | None = None
    theme: Theme | None = None


@router.get("", response_model=SettingsRead)
def read_settings(user: CurrentUser, session: SessionDep) -> UserSettings:
    return session.get_one(UserSettings, user.id)


@router.patch("", response_model=SettingsRead)
def update_settings(
    changes: SettingsUpdate, user: CurrentUser, session: SessionDep
) -> UserSettings:
    settings = session.get_one(UserSettings, user.id)
    for name, value in changes.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(settings, name, value)
    settings.updated_at = utcnow()
    session.add(settings)
    session.commit()
    session.refresh(settings)
    return settings
