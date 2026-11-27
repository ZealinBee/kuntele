"""Everything the dashboard shows, in one request."""

from datetime import date

from fastapi import APIRouter
from pydantic import BaseModel

from app.deps import CurrentUser, SessionDep
from app.models import UserSettings
from app.services.stats import build_dashboard

router = APIRouter(tags=["dashboard"])


class Today(BaseModel):
    due_reviews: int
    extensive_minutes: float
    intensive_minutes: float
    streak_days: int


class AccuracyPoint(BaseModel):
    date: date
    accuracy: float
    attempts: int


class ErrorWeek(BaseModel):
    week_start: date
    missing_word: int
    extra_word: int
    wrong_ending: int
    vowel_length: int
    consonant_length: int
    umlaut: int
    number: int
    wrong_word: int


class ListeningDay(BaseModel):
    date: date
    extensive: float
    intensive: float


class Ratio(BaseModel):
    # The number of days the figures cover.
    days: int
    extensive_minutes: float
    intensive_minutes: float
    extensive_pct: int | None
    target_pct: int


class ClipPoint(BaseModel):
    clip_id: int
    title: str
    words_per_minute: float
    accuracy: float
    attempts: int


class FocusItem(BaseModel):
    category: str
    count: int


class Total(BaseModel):
    """All listening ever recorded."""

    extensive_minutes: float
    intensive_minutes: float


class Dashboard(BaseModel):
    today: Today
    total: Total
    accuracy: list[AccuracyPoint]
    errors_by_week: list[ErrorWeek]
    listening: list[ListeningDay]
    ratio: Ratio
    wpm_accuracy: list[ClipPoint]
    focus: list[FocusItem]


@router.get("/dashboard", response_model=Dashboard)
def read_dashboard(user: CurrentUser, session: SessionDep) -> dict:
    target = session.get_one(UserSettings, user.id).extensive_target_pct
    return build_dashboard(session, user.id, target)
