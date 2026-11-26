"""The listening log: extensive listening entered by hand, intensive recorded by the app."""

from datetime import date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlmodel import col, select

from app.deps import CurrentUser, SessionDep
from app.models import Clip, ListeningLog
from app.models.enums import ListeningKind

router = APIRouter(prefix="/listening", tags=["listening log"])


class LogCreate(BaseModel):
    # What I listened to: a podcast, Yle, a TV series...
    source: str = Field(min_length=1, max_length=200)
    minutes: float = Field(gt=0, le=24 * 60)
    logged_on: date | None = None
    note: str | None = Field(default=None, max_length=500)


class LogRead(BaseModel):
    id: int
    kind: str
    source: str
    minutes: float
    note: str | None
    logged_on: date
    # For intensive time recorded by the app: the clip it was spent on.
    clip_id: int | None
    clip_title: str | None
    created_at: datetime


@router.post("", response_model=LogRead, status_code=status.HTTP_201_CREATED)
def log_extensive_listening(entry: LogCreate, user: CurrentUser, session: SessionDep) -> LogRead:
    """Record easy, high-volume listening done outside the app."""
    logged_on = entry.logged_on or date.today()
    if logged_on > date.today():
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Listening cannot be logged for a future date."
        )
    row = ListeningLog(
        user_id=user.id,
        kind=ListeningKind.EXTENSIVE,
        source=entry.source.strip(),
        minutes=round(entry.minutes, 2),
        note=(entry.note or "").strip() or None,
        logged_on=logged_on,
    )
    session.add(row)
    session.commit()
    session.refresh(row)
    return LogRead(**row.model_dump(), clip_title=None)


@router.get("", response_model=list[LogRead])
def list_listening(
    user: CurrentUser,
    session: SessionDep,
    days: Annotated[int, Query(ge=1, le=366)] = 30,
) -> list[LogRead]:
    """Entries from the last `days` days, newest first."""
    since = date.today() - timedelta(days=days - 1)
    rows = session.exec(
        select(ListeningLog, Clip.title)
        .join(Clip, col(Clip.id) == col(ListeningLog.clip_id), isouter=True)
        .where(ListeningLog.user_id == user.id, ListeningLog.logged_on >= since)
        .order_by(col(ListeningLog.logged_on).desc(), col(ListeningLog.id).desc())
    ).all()
    return [LogRead(**row.model_dump(), clip_title=title) for row, title in rows]


@router.delete("/{log_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_log(log_id: int, user: CurrentUser, session: SessionDep) -> None:
    row = session.get(ListeningLog, log_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entry not found")
    session.delete(row)
    session.commit()
