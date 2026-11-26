"""Recording listening time.

Extensive listening is logged by hand. Intensive listening (work done inside
the app) is recorded automatically, into one row per day and clip, so the
dashboard can add both up the same way.
"""

from datetime import date

from sqlmodel import Session, select

from app.models import ListeningLog
from app.models.enums import ListeningKind

# The label on rows the app records itself.
APP_SOURCE = "Kuuntele"

# One report of activity can add at most this much. It guards against a
# client that reports a huge number after the laptop was asleep.
MAX_SECONDS_PER_REPORT = 300.0


def add_intensive_time(
    session: Session, user_id: int, clip_id: int | None, seconds: float, on: date | None = None
) -> float:
    """Add active time to today's intensive total for a clip.

    Returns the number of seconds actually counted. Does not commit.
    """
    counted = max(0.0, min(seconds, MAX_SECONDS_PER_REPORT))
    if counted == 0:
        return 0.0
    day = on or date.today()
    row = session.exec(
        select(ListeningLog).where(
            ListeningLog.user_id == user_id,
            ListeningLog.kind == ListeningKind.INTENSIVE,
            ListeningLog.logged_on == day,
            ListeningLog.clip_id == clip_id,
            ListeningLog.source == APP_SOURCE,
        )
    ).first()
    if row is None:
        row = ListeningLog(
            user_id=user_id,
            kind=ListeningKind.INTENSIVE,
            source=APP_SOURCE,
            minutes=0.0,
            logged_on=day,
            clip_id=clip_id,
        )
    row.minutes = round(row.minutes + counted / 60, 4)
    session.add(row)
    return counted
