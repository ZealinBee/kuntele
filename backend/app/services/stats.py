"""The numbers behind the dashboard.

Everything is bucketed by local calendar day in Python rather than in SQL, so
the same code gives the same answers on SQLite and Postgres.
"""

from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy import func
from sqlmodel import Session, col, select

from app.models import AttemptError, Clip, DictationAttempt, ListeningLog, ReviewCard
from app.models.base import utcnow
from app.models.enums import ErrorCategory, ListeningKind

ACCURACY_DAYS = 60
MINUTES_DAYS = 30
ERROR_WEEKS = 8
FOCUS_DAYS = 7
# The extensive/intensive balance is judged over the last two weeks.
RATIO_DAYS = 14


def local_day(moment: datetime) -> date:
    """The calendar day of a UTC timestamp, in the server's local time."""
    return moment.astimezone().date()


def week_start(day: date) -> date:
    """The Monday of the week `day` falls in."""
    return day - timedelta(days=day.weekday())


@dataclass
class DayMinutes:
    extensive: float = 0.0
    intensive: float = 0.0

    @property
    def total(self) -> float:
        return self.extensive + self.intensive


def minutes_by_day(session: Session, user_id: int, since: date) -> dict[date, DayMinutes]:
    days: dict[date, DayMinutes] = defaultdict(DayMinutes)
    rows = session.exec(
        select(ListeningLog).where(ListeningLog.user_id == user_id, ListeningLog.logged_on >= since)
    ).all()
    for row in rows:
        if row.kind == ListeningKind.EXTENSIVE:
            days[row.logged_on].extensive += row.minutes
        else:
            days[row.logged_on].intensive += row.minutes
    return days


def total_minutes(session: Session, user_id: int) -> dict[str, float]:
    """All listening ever recorded, extensive and intensive."""
    rows = session.exec(
        select(ListeningLog.kind, func.sum(ListeningLog.minutes))
        .where(ListeningLog.user_id == user_id)
        .group_by(ListeningLog.kind)
    ).all()
    sums = {kind: float(minutes or 0) for kind, minutes in rows}
    return {
        "extensive_minutes": round(sums.get(ListeningKind.EXTENSIVE, 0.0), 1),
        "intensive_minutes": round(sums.get(ListeningKind.INTENSIVE, 0.0), 1),
    }


def counted_attempts(session: Session, user_id: int, since: date) -> list[DictationAttempt]:
    # A day earlier in UTC, so nothing is lost to the time-zone difference;
    # the exact local day is checked afterwards.
    cutoff = datetime.combine(since - timedelta(days=1), datetime.min.time()).astimezone()
    attempts = session.exec(
        select(DictationAttempt).where(
            DictationAttempt.user_id == user_id,
            col(DictationAttempt.counted).is_(True),
            DictationAttempt.created_at >= cutoff,
        )
    ).all()
    return [attempt for attempt in attempts if local_day(attempt.created_at) >= since]


def streak_days(active_days: set[date], today: date) -> int:
    """Consecutive days with practice, ending today (or yesterday, if today is still open)."""
    day = today if today in active_days else today - timedelta(days=1)
    streak = 0
    while day in active_days:
        streak += 1
        day -= timedelta(days=1)
    return streak


def build_dashboard(session: Session, user_id: int, extensive_target_pct: int) -> dict:
    today = date.today()
    earliest = today - timedelta(days=max(ACCURACY_DAYS, ERROR_WEEKS * 7) + 7)
    attempts = counted_attempts(session, user_id, earliest)
    # Looking back a year is enough to count any realistic streak.
    minutes = minutes_by_day(session, user_id, today - timedelta(days=366))

    # --- Today ---------------------------------------------------------------
    due_reviews = len(
        session.exec(
            select(ReviewCard.id).where(
                ReviewCard.user_id == user_id,
                col(ReviewCard.suspended).is_(False),
                ReviewCard.due <= utcnow(),
            )
        ).all()
    )
    active_days = {day for day, value in minutes.items() if value.total > 0}
    active_days |= {local_day(attempt.created_at) for attempt in attempts}
    today_minutes = minutes.get(today, DayMinutes())

    # --- Accuracy over time --------------------------------------------------
    accuracy_since = today - timedelta(days=ACCURACY_DAYS - 1)
    by_day: dict[date, list[float]] = defaultdict(list)
    for attempt in attempts:
        day = local_day(attempt.created_at)
        if day >= accuracy_since:
            by_day[day].append(attempt.accuracy)
    accuracy = [
        {
            "date": day,
            "accuracy": round(sum(values) / len(values), 4),
            "attempts": len(values),
        }
        for day, values in sorted(by_day.items())
    ]

    # --- Errors by category per week -----------------------------------------
    first_week = week_start(today) - timedelta(weeks=ERROR_WEEKS - 1)
    attempt_day = {attempt.id: local_day(attempt.created_at) for attempt in attempts}
    errors = session.exec(
        select(AttemptError).where(
            AttemptError.user_id == user_id, col(AttemptError.attempt_id).in_(list(attempt_day))
        )
    ).all()
    weekly: dict[date, Counter[str]] = {
        first_week + timedelta(weeks=index): Counter() for index in range(ERROR_WEEKS)
    }
    recent: Counter[str] = Counter()
    focus_since = today - timedelta(days=FOCUS_DAYS - 1)
    for error in errors:
        day = attempt_day[error.attempt_id]
        if week_start(day) in weekly:
            weekly[week_start(day)][error.category] += 1
        if day >= focus_since:
            recent[error.category] += 1
    errors_by_week = [
        {"week_start": week, **{category.value: counts[category] for category in ErrorCategory}}
        for week, counts in sorted(weekly.items())
    ]

    # --- Listening minutes ---------------------------------------------------
    minutes_since = today - timedelta(days=MINUTES_DAYS - 1)
    listening = [
        {
            "date": day,
            "extensive": round(minutes.get(day, DayMinutes()).extensive, 1),
            "intensive": round(minutes.get(day, DayMinutes()).intensive, 1),
        }
        for day in (minutes_since + timedelta(days=offset) for offset in range(MINUTES_DAYS))
    ]

    ratio_since = today - timedelta(days=RATIO_DAYS - 1)
    extensive = sum(value.extensive for day, value in minutes.items() if day >= ratio_since)
    intensive = sum(value.intensive for day, value in minutes.items() if day >= ratio_since)
    total = extensive + intensive

    # --- Speech rate against accuracy, per clip -------------------------------
    by_clip: dict[int, list[float]] = defaultdict(list)
    for attempt in attempts:
        if attempt.clip_id is not None:
            by_clip[attempt.clip_id].append(attempt.accuracy)
    clips = session.exec(select(Clip).where(col(Clip.id).in_(list(by_clip)))).all()
    wpm_accuracy = [
        {
            "clip_id": clip.id,
            "title": clip.title,
            "words_per_minute": clip.words_per_minute,
            "accuracy": round(sum(by_clip[clip.id]) / len(by_clip[clip.id]), 4),
            "attempts": len(by_clip[clip.id]),
        }
        for clip in clips
        if clip.words_per_minute is not None
    ]

    return {
        "today": {
            "due_reviews": due_reviews,
            "extensive_minutes": round(today_minutes.extensive, 1),
            "intensive_minutes": round(today_minutes.intensive, 1),
            "streak_days": streak_days(active_days, today),
        },
        "total": total_minutes(session, user_id),
        "accuracy": accuracy,
        "errors_by_week": errors_by_week,
        "listening": listening,
        "ratio": {
            "days": RATIO_DAYS,
            "extensive_minutes": round(extensive, 1),
            "intensive_minutes": round(intensive, 1),
            # None until there is something to compare.
            "extensive_pct": round(100 * extensive / total) if total > 0 else None,
            "target_pct": extensive_target_pct,
        },
        "wpm_accuracy": sorted(wpm_accuracy, key=lambda item: item["words_per_minute"]),
        # The two commonest kinds of mistake in the last week.
        "focus": [
            {"category": category, "count": count} for category, count in recent.most_common(2)
        ],
    }
