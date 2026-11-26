"""Spaced-repetition review of failed sentences."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON
from sqlmodel import Field, SQLModel

from app.models.base import UTCDateTime, created_at_field, user_fk, utcnow


class ReviewCard(SQLModel, table=True):
    __tablename__ = "review_cards"

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    sentence_id: int = Field(foreign_key="sentences.id", unique=True, ondelete="CASCADE")
    due: datetime = Field(default_factory=utcnow, sa_type=UTCDateTime, nullable=False, index=True)
    # The scheduler's own card state, stored as it serializes it.
    scheduler_state: dict[str, Any] = Field(default_factory=dict, sa_type=JSON)
    reps: int = 0
    lapses: int = 0
    suspended: bool = False
    created_at: datetime = created_at_field()


class ReviewLog(SQLModel, table=True):
    __tablename__ = "review_logs"

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    card_id: int = Field(foreign_key="review_cards.id", index=True, ondelete="CASCADE")
    attempt_id: int | None = Field(
        default=None, foreign_key="dictation_attempts.id", ondelete="SET NULL"
    )
    # 1 = again, 2 = hard, 3 = good, 4 = easy.
    rating: int
    reviewed_at: datetime = Field(
        default_factory=utcnow, sa_type=UTCDateTime, nullable=False, index=True
    )
    # The card as it was before this review, so the review can be undone
    # (when the attempt is discarded because the transcript was wrong).
    previous_state: dict[str, Any] = Field(default_factory=dict, sa_type=JSON)
    previous_due: datetime | None = Field(default=None, sa_type=UTCDateTime, nullable=True)
