"""The 5-step listening cycle: gist, detail, reveal, dictate, final.

A session is one pass through the cycle for a clip. It remembers the current
step, the gist, the sentences flagged as hard and the time spent, so it can
be paused and picked up again later.
"""

from datetime import datetime

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlmodel import Session, col, delete, select

from app.api.clips import get_clip_or_404
from app.deps import CurrentUser, SessionDep
from app.models import Clip, CycleSession, DictationAttempt, Sentence, SentenceFlag, User
from app.models.base import utcnow
from app.models.enums import ClipStatus, CycleStep, SessionStatus, StudyStatus
from app.services.listening import add_intensive_time

router = APIRouter(tags=["listening cycle"])


# The shortest part of a clip a session can cover.
MIN_EXCERPT_SECONDS = 5.0


class SessionStart(BaseModel):
    """Which part of the clip a new session covers. Leave both out for all of it."""

    start_s: float | None = Field(default=None, ge=0)
    end_s: float | None = Field(default=None, ge=0)


class SuggestedStart(BaseModel):
    start_s: float


class SessionRead(BaseModel):
    id: int
    clip_id: int
    # The part of the clip covered; both None for the whole clip.
    start_s: float | None
    end_s: float | None
    step: str
    status: str
    gist: str | None
    comprehension_rating: int | None
    active_seconds: float
    # Sentences marked as hard, in transcript order.
    flagged_sentence_ids: list[int]
    # Sentences already dictated in this session (so a resumed session skips them).
    dictated_sentence_ids: list[int]
    # Average accuracy of this session's dictations, or None if there were none.
    dictation_accuracy: float | None
    started_at: datetime
    completed_at: datetime | None


class SessionUpdate(BaseModel):
    step: CycleStep | None = None
    gist: str | None = Field(default=None, max_length=1000)
    # "paused" when I leave mid-cycle, "active" when I come back.
    status: SessionStatus | None = None
    # Seconds of activity since the last report.
    add_active_seconds: float | None = Field(default=None, ge=0)


class CompleteRequest(BaseModel):
    comprehension_rating: int = Field(ge=1, le=5)


class FlagRequest(BaseModel):
    sentence_id: int
    # "detail_listen" from the hotkey while listening, "manual" when added later.
    source: str = Field(default="detail_listen", max_length=32)


def get_session_or_404(session: Session, user: User, session_id: int) -> CycleSession:
    cycle = session.get(CycleSession, session_id)
    if cycle is None or cycle.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")
    return cycle


def to_read(session: Session, cycle: CycleSession) -> SessionRead:
    flagged = session.exec(
        select(SentenceFlag.sentence_id)
        .join(Sentence, col(Sentence.id) == col(SentenceFlag.sentence_id))
        .where(SentenceFlag.session_id == cycle.id)
        .order_by(col(Sentence.position))
    ).all()
    attempts = session.exec(
        select(DictationAttempt)
        .where(
            DictationAttempt.session_id == cycle.id,
            col(DictationAttempt.counted).is_(True),
            col(DictationAttempt.sentence_id).is_not(None),
        )
        .order_by(col(DictationAttempt.id))
    ).all()
    # The latest attempt per sentence is the one that counts.
    latest = {attempt.sentence_id: attempt.accuracy for attempt in attempts}
    return SessionRead(
        **cycle.model_dump(),
        flagged_sentence_ids=list(flagged),
        dictated_sentence_ids=list(latest),
        dictation_accuracy=round(sum(latest.values()) / len(latest), 4) if latest else None,
    )


def unfinished_session(session: Session, clip: Clip) -> CycleSession | None:
    return session.exec(
        select(CycleSession)
        .where(CycleSession.clip_id == clip.id, CycleSession.status != SessionStatus.COMPLETED)
        .order_by(col(CycleSession.id).desc())
    ).first()


@router.get("/clips/{clip_id}/session", response_model=SessionRead | None)
def read_unfinished_session(
    clip_id: int, user: CurrentUser, session: SessionDep
) -> SessionRead | None:
    """The clip's unfinished session, if there is one to resume."""
    clip = get_clip_or_404(session, user, clip_id)
    cycle = unfinished_session(session, clip)
    return to_read(session, cycle) if cycle else None


def _checked_range(clip: Clip, excerpt: SessionStart | None) -> tuple[float | None, float | None]:
    """The part of the clip a new session should cover; (None, None) for all of it."""
    if excerpt is None or (excerpt.start_s is None and excerpt.end_s is None):
        return None, None
    duration = clip.duration_s or 0.0
    start = max(excerpt.start_s or 0.0, 0.0)
    end = min(excerpt.end_s if excerpt.end_s is not None else duration, duration)
    if end - start < MIN_EXCERPT_SECONDS:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"An excerpt must be at least {MIN_EXCERPT_SECONDS:g} seconds long.",
        )
    # An excerpt that is the whole clip is stored as "the whole clip".
    if start <= 0 and end >= duration:
        return None, None
    return round(start, 3), round(end, 3)


@router.get("/clips/{clip_id}/session/suggested-start", response_model=SuggestedStart)
def suggest_start(clip_id: int, user: CurrentUser, session: SessionDep) -> SuggestedStart:
    """Where the next excerpt could begin: where the last finished one ended."""
    clip = get_clip_or_404(session, user, clip_id)
    last = session.exec(
        select(CycleSession)
        .where(CycleSession.clip_id == clip.id, CycleSession.status == SessionStatus.COMPLETED)
        .order_by(col(CycleSession.completed_at).desc(), col(CycleSession.id).desc())
    ).first()
    duration = clip.duration_s or 0.0
    # Nothing finished yet, or the last excerpt ran to the end: start from the top.
    if last is None or last.end_s is None or last.end_s >= duration - MIN_EXCERPT_SECONDS:
        return SuggestedStart(start_s=0.0)
    return SuggestedStart(start_s=last.end_s)


@router.post("/clips/{clip_id}/session", response_model=SessionRead)
def start_or_resume_session(
    clip_id: int, user: CurrentUser, session: SessionDep, excerpt: SessionStart | None = None
) -> SessionRead:
    """Resume the clip's unfinished session, or start a new one.

    A new session can be limited to part of the clip. A resumed session keeps
    the part it was started with.
    """
    clip = get_clip_or_404(session, user, clip_id)
    if clip.status != ClipStatus.READY:
        raise HTTPException(status.HTTP_409_CONFLICT, "This clip is not ready yet.")

    cycle = unfinished_session(session, clip)
    if cycle is None:
        start_s, end_s = _checked_range(clip, excerpt)
        cycle = CycleSession(user_id=user.id, clip_id=clip.id, start_s=start_s, end_s=end_s)
    cycle.status = SessionStatus.ACTIVE
    cycle.updated_at = utcnow()
    session.add(cycle)
    if clip.study_status == StudyStatus.NEW:
        clip.study_status = StudyStatus.IN_PROGRESS
        session.add(clip)
    session.commit()
    session.refresh(cycle)
    return to_read(session, cycle)


@router.post("/clips/{clip_id}/session/restart", response_model=SessionRead)
def restart_session(
    clip_id: int, user: CurrentUser, session: SessionDep, excerpt: SessionStart | None = None
) -> SessionRead:
    """Abandon the unfinished session and begin the cycle again from the first step."""
    clip = get_clip_or_404(session, user, clip_id)
    old = unfinished_session(session, clip)
    if old is not None:
        session.delete(old)
        session.commit()
    return start_or_resume_session(clip_id, user, session, excerpt)


@router.patch("/sessions/{session_id}", response_model=SessionRead)
def update_session(
    session_id: int, changes: SessionUpdate, user: CurrentUser, session: SessionDep
) -> SessionRead:
    cycle = get_session_or_404(session, user, session_id)
    if cycle.status == SessionStatus.COMPLETED:
        raise HTTPException(status.HTTP_409_CONFLICT, "This session is already finished.")

    sent = changes.model_dump(exclude_unset=True)
    if sent.get("step"):
        cycle.step = sent["step"]
    if "gist" in sent:
        cycle.gist = (sent["gist"] or "").strip() or None
    if sent.get("status") in (SessionStatus.ACTIVE, SessionStatus.PAUSED):
        cycle.status = sent["status"]
    if sent.get("add_active_seconds"):
        counted = add_intensive_time(session, user.id, cycle.clip_id, sent["add_active_seconds"])
        cycle.active_seconds = round(cycle.active_seconds + counted, 1)
    cycle.updated_at = utcnow()
    session.add(cycle)
    session.commit()
    session.refresh(cycle)
    return to_read(session, cycle)


@router.post("/sessions/{session_id}/complete", response_model=SessionRead)
def complete_session(
    session_id: int, request: CompleteRequest, user: CurrentUser, session: SessionDep
) -> SessionRead:
    cycle = get_session_or_404(session, user, session_id)
    cycle.comprehension_rating = request.comprehension_rating
    cycle.status = SessionStatus.COMPLETED
    cycle.step = CycleStep.FINAL
    cycle.completed_at = cycle.completed_at or utcnow()
    cycle.updated_at = utcnow()
    session.add(cycle)

    clip = session.get(Clip, cycle.clip_id)
    if clip is not None:
        # The clip itself is done only when the session reached its end;
        # after an excerpt from the middle there is more of it to work through.
        duration = clip.duration_s or 0.0
        reached_end = cycle.end_s is None or cycle.end_s >= duration - MIN_EXCERPT_SECONDS
        clip.study_status = StudyStatus.COMPLETED if reached_end else StudyStatus.IN_PROGRESS
        session.add(clip)
    session.commit()
    session.refresh(cycle)
    return to_read(session, cycle)


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def discard_session(session_id: int, user: CurrentUser, session: SessionDep) -> None:
    """Throw away an unfinished session, so a new one can be set up for the clip."""
    cycle = get_session_or_404(session, user, session_id)
    if cycle.status == SessionStatus.COMPLETED:
        raise HTTPException(status.HTTP_409_CONFLICT, "A finished session cannot be discarded.")
    session.delete(cycle)
    session.commit()


@router.get("/sessions/{session_id}", response_model=SessionRead)
def read_session(session_id: int, user: CurrentUser, session: SessionDep) -> SessionRead:
    return to_read(session, get_session_or_404(session, user, session_id))


@router.put("/sessions/{session_id}/flags", response_model=SessionRead)
def flag_sentence(
    session_id: int, request: FlagRequest, user: CurrentUser, session: SessionDep
) -> SessionRead:
    """Mark a sentence as hard. Flagging it twice changes nothing."""
    cycle = get_session_or_404(session, user, session_id)
    sentence = session.get(Sentence, request.sentence_id)
    if sentence is None or sentence.clip_id != cycle.clip_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sentence not found in this clip")

    existing = session.exec(
        select(SentenceFlag).where(
            SentenceFlag.session_id == cycle.id, SentenceFlag.sentence_id == sentence.id
        )
    ).first()
    if existing is None:
        session.add(
            SentenceFlag(
                user_id=user.id,
                session_id=cycle.id,
                sentence_id=sentence.id,
                source=request.source,
            )
        )
        session.commit()
    return to_read(session, cycle)


@router.delete("/sessions/{session_id}/flags/{sentence_id}", response_model=SessionRead)
def unflag_sentence(
    session_id: int, sentence_id: int, user: CurrentUser, session: SessionDep
) -> SessionRead:
    cycle = get_session_or_404(session, user, session_id)
    session.exec(
        delete(SentenceFlag).where(
            col(SentenceFlag.session_id) == cycle.id,
            col(SentenceFlag.sentence_id) == sentence_id,
        )
    )
    session.commit()
    return to_read(session, cycle)
