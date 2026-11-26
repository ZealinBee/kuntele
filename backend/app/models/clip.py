"""Clips, their tags, and the sentences of their transcripts."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, UniqueConstraint
from sqlmodel import Field, SQLModel

from app.models.base import UTCDateTime, created_at_field, user_fk, utcnow
from app.models.enums import ClipStatus, StudyStatus


class Clip(SQLModel, table=True):
    __tablename__ = "clips"

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    title: str
    source_type: str
    source_url: str | None = None
    original_filename: str | None = None
    language: str = "fi"

    status: str = Field(default=ClipStatus.IMPORTING, index=True)
    study_status: str = Field(default=StudyStatus.NEW, index=True)

    duration_s: float | None = None
    words_per_minute: float | None = None
    # My own 1-5 rating of how hard the clip is.
    difficulty: int | None = None

    # Storage keys, resolved through the storage adapter (never file paths).
    audio_key: str | None = None
    peaks_key: str | None = None

    transcription_provider: str | None = None
    transcription_model: str | None = None

    created_at: datetime = created_at_field()
    updated_at: datetime = Field(default_factory=utcnow, sa_type=UTCDateTime, nullable=False)


class Tag(SQLModel, table=True):
    __tablename__ = "tags"
    __table_args__ = (UniqueConstraint("user_id", "name"),)

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    name: str


class ClipTag(SQLModel, table=True):
    __tablename__ = "clip_tags"

    clip_id: int = Field(foreign_key="clips.id", primary_key=True, ondelete="CASCADE")
    tag_id: int = Field(foreign_key="tags.id", primary_key=True, ondelete="CASCADE")


class Sentence(SQLModel, table=True):
    __tablename__ = "sentences"

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    clip_id: int = Field(foreign_key="clips.id", index=True, ondelete="CASCADE")
    # Order within the clip, starting at 0.
    position: int
    start_s: float
    end_s: float
    text: str
    # What the transcriber produced, kept so edits can be compared or undone.
    original_text: str
    # [{"text": "moi", "start": 1.20, "end": 1.45, "prob": 0.98}, ...]
    words: list[dict[str, Any]] = Field(default_factory=list, sa_type=JSON)
    edited: bool = False

    created_at: datetime = created_at_field()
    updated_at: datetime = Field(default_factory=utcnow, sa_type=UTCDateTime, nullable=False)
