"""Background jobs (imports and other long-running work)."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON
from sqlmodel import Field, SQLModel

from app.models.base import created_at_field, optional_datetime_field, user_fk
from app.models.enums import JobStatus


class Job(SQLModel, table=True):
    __tablename__ = "jobs"

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = user_fk()
    kind: str = Field(index=True)
    status: str = Field(default=JobStatus.QUEUED, index=True)
    # The pipeline stage currently running, e.g. "download" or "transcribe".
    stage: str | None = None
    # Overall progress from 0.0 to 1.0.
    progress: float = 0.0
    message: str | None = None
    error: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict, sa_type=JSON)
    clip_id: int | None = Field(
        default=None, foreign_key="clips.id", index=True, ondelete="CASCADE"
    )

    created_at: datetime = created_at_field()
    started_at: datetime | None = optional_datetime_field()
    finished_at: datetime | None = optional_datetime_field()
