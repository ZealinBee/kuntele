"""The listening cycle and dictation attempts."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, UniqueConstraint
from sqlmodel import Field, SQLModel

from app.models.base import (
    UTCDateTime,
    created_at_field,
    optional_datetime_field,
    user_fk,
    utcnow,
)
from app.models.enums import AttemptContext, CycleStep, SessionStatus


class CycleSession(SQLModel, table=True):
    """One pass through the 5-step listening cycle for a clip."""

    __tablename__ = "cycle_sessions"

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    clip_id: int = Field(foreign_key="clips.id", index=True, ondelete="CASCADE")
    step: str = CycleStep.GIST
    status: str = Field(default=SessionStatus.ACTIVE, index=True)
    # My one-line summary after the first listen.
    gist: str | None = None
    # Self-rated comprehension (1-5) after the final listen.
    comprehension_rating: int | None = None
    # Time actively spent in the session; this feeds the intensive-listening total.
    active_seconds: float = 0.0
    # The part of the clip this session covers, in seconds. Both are None when
    # the session covers the whole clip.
    start_s: float | None = None
    end_s: float | None = None

    started_at: datetime = created_at_field()
    updated_at: datetime = Field(default_factory=utcnow, sa_type=UTCDateTime, nullable=False)
    completed_at: datetime | None = optional_datetime_field()


class SentenceFlag(SQLModel, table=True):
    """A sentence marked as hard during a session."""

    __tablename__ = "sentence_flags"
    __table_args__ = (UniqueConstraint("session_id", "sentence_id"),)

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    session_id: int = Field(foreign_key="cycle_sessions.id", index=True, ondelete="CASCADE")
    sentence_id: int = Field(foreign_key="sentences.id", index=True, ondelete="CASCADE")
    # "detail_listen" when flagged with the hotkey, "manual" when added afterwards.
    source: str = "detail_listen"
    created_at: datetime = created_at_field()


class DictationAttempt(SQLModel, table=True):
    __tablename__ = "dictation_attempts"

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    # Attempts outlive transcript edits: the sentence may later be merged or split.
    sentence_id: int | None = Field(
        default=None, foreign_key="sentences.id", index=True, ondelete="SET NULL"
    )
    clip_id: int | None = Field(
        default=None, foreign_key="clips.id", index=True, ondelete="SET NULL"
    )
    session_id: int | None = Field(
        default=None, foreign_key="cycle_sessions.id", index=True, ondelete="SET NULL"
    )
    context: str = AttemptContext.CYCLE

    answer_text: str
    # A snapshot of the transcript at the time, so history survives later edits.
    reference_text: str
    accuracy: float
    # The aligned word-by-word diff, stored so the result view can be redrawn.
    diff: list[dict[str, Any]] = Field(default_factory=list, sa_type=JSON)
    # {"word_count": true, "first_letters": false, "revealed_words": 1}
    hints: dict[str, Any] = Field(default_factory=dict, sa_type=JSON)
    replay_count: int = 0
    playback_speed: float = 1.0
    duration_s: float | None = None
    # False when I reported the transcript itself as wrong.
    counted: bool = True

    created_at: datetime = Field(
        default_factory=utcnow, sa_type=UTCDateTime, nullable=False, index=True
    )


class AttemptError(SQLModel, table=True):
    """One classified mistake inside a dictation attempt."""

    __tablename__ = "attempt_errors"

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    attempt_id: int = Field(foreign_key="dictation_attempts.id", index=True, ondelete="CASCADE")
    category: str = Field(index=True)
    expected: str | None = None
    actual: str | None = None
    # Word index in the reference sentence.
    position: int | None = None
    created_at: datetime = created_at_field()
