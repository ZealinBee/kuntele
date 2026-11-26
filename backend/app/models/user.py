"""Users and their settings."""

from datetime import date, datetime

from sqlmodel import Field, SQLModel

from app.models.base import UTCDateTime, created_at_field, utcnow

DEFAULT_TEST_DATE = date(2027, 1, 16)


class User(SQLModel, table=True):
    __tablename__ = "users"

    id: int | None = Field(default=None, primary_key=True)
    email: str = Field(unique=True, index=True)
    display_name: str = ""
    created_at: datetime = created_at_field()


class UserSettings(SQLModel, table=True):
    __tablename__ = "user_settings"

    user_id: int = Field(foreign_key="users.id", primary_key=True, ondelete="CASCADE")
    transcription_provider: str = "auto"
    whisper_model: str = "large-v3"
    playback_speed: float = 1.0
    # Sentences scoring below this accuracy enter the review queue.
    review_accuracy_threshold: float = 0.85
    # Target share of listening time that should be extensive (the rest is intensive).
    extensive_target_pct: int = 65
    test_date: date = DEFAULT_TEST_DATE
    theme: str = "system"
    updated_at: datetime = Field(default_factory=utcnow, sa_type=UTCDateTime, nullable=False)
