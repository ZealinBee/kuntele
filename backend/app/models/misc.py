"""Listening log, vocabulary, and the AI response cache."""

from datetime import date, datetime
from typing import Any

from sqlalchemy import JSON
from sqlmodel import Field, SQLModel

from app.models.base import created_at_field, user_fk


class ListeningLog(SQLModel, table=True):
    """Minutes of listening, either logged by hand or recorded by the app."""

    __tablename__ = "listening_logs"

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    kind: str = Field(index=True)
    source: str = ""
    minutes: float
    note: str | None = None
    logged_on: date = Field(index=True)
    clip_id: int | None = Field(default=None, foreign_key="clips.id", ondelete="SET NULL")
    created_at: datetime = created_at_field()


class VocabItem(SQLModel, table=True):
    __tablename__ = "vocab_items"

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    surface: str
    lemma: str | None = Field(default=None, index=True)
    gloss: str | None = None
    sentence_id: int | None = Field(default=None, foreign_key="sentences.id", ondelete="SET NULL")
    clip_id: int | None = Field(default=None, foreign_key="clips.id", ondelete="SET NULL")
    # Snapshot of the sentence and its timing, so the entry survives transcript edits.
    context_text: str = ""
    context_start_s: float | None = None
    context_end_s: float | None = None
    created_at: datetime = created_at_field()


class AICache(SQLModel, table=True):
    """Cached AI responses, keyed by a hash of the request.

    This table is deliberately not user-owned: a gloss for a Finnish word is the
    same for everyone, so the cache is shared.
    """

    __tablename__ = "ai_cache"

    id: int | None = Field(default=None, primary_key=True)
    input_hash: str = Field(unique=True, index=True)
    kind: str = Field(index=True)
    model: str
    request: dict[str, Any] = Field(default_factory=dict, sa_type=JSON)
    response: dict[str, Any] = Field(default_factory=dict, sa_type=JSON)
    created_at: datetime = created_at_field()
