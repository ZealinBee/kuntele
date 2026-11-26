"""Dictation: check an answer, and discard an attempt when the transcript was wrong."""

from collections import Counter
from datetime import datetime
from typing import Any

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlmodel import Session, col, delete

from app.ai import tasks
from app.ai.client import AIError
from app.api.sentences import get_sentence_or_404
from app.deps import AIClientDep, CurrentUser, LemmatizerDep, SessionDep
from app.finnish.dictation import ERROR
from app.models import AttemptError, DictationAttempt, User
from app.models.enums import AttemptContext
from app.services.dictation import (
    make_equivalence_judge,
    passing_threshold,
    record_attempt,
)
from app.services.review import undo_attempt

router = APIRouter(prefix="/dictation", tags=["dictation"])


class Hints(BaseModel):
    """Which rungs of the hint ladder were used."""

    word_count: bool = False
    first_letters: bool = False
    revealed_words: int = Field(default=0, ge=0)


class CheckRequest(BaseModel):
    sentence_id: int
    answer: str = Field(max_length=2000)
    context: AttemptContext = AttemptContext.PRACTICE
    session_id: int | None = None
    hints: Hints = Hints()
    replay_count: int = Field(default=0, ge=0)
    playback_speed: float = Field(default=1.0, gt=0, le=3)
    # Seconds from first hearing the sentence to submitting the answer.
    duration_s: float | None = Field(default=None, ge=0)


class ReviewInfo(BaseModel):
    # "again", "hard", "good" or "easy".
    rating: str
    next_due: datetime
    interval_days: float


class AttemptRead(BaseModel):
    id: int
    sentence_id: int | None
    accuracy: float
    # True when the accuracy reaches the review threshold from Settings.
    passed: bool
    threshold: float
    reference_text: str
    answer_text: str
    # The aligned word-by-word verdicts (see app/finnish/dictation.py).
    words: list[dict[str, Any]]
    # How many words fell into each error category.
    error_counts: dict[str, int]
    hints: dict[str, Any]
    counted: bool
    created_at: datetime
    # For a review attempt: how it was rated and when the sentence comes back.
    review: ReviewInfo | None = None
    # True when this attempt put the sentence into the review queue.
    queued_for_review: bool = False


def attempt_to_read(session: Session, attempt: DictationAttempt) -> AttemptRead:
    threshold = passing_threshold(session, attempt.user_id)
    counts = Counter(
        category
        for word in attempt.diff
        if word["kind"] == ERROR
        for category in word["categories"]
    )
    return AttemptRead(
        id=attempt.id,
        sentence_id=attempt.sentence_id,
        accuracy=attempt.accuracy,
        passed=attempt.accuracy >= threshold,
        threshold=threshold,
        reference_text=attempt.reference_text,
        answer_text=attempt.answer_text,
        words=attempt.diff,
        error_counts=dict(counts),
        hints=attempt.hints,
        counted=attempt.counted,
        created_at=attempt.created_at,
    )


def get_attempt_or_404(session: Session, user: User, attempt_id: int) -> DictationAttempt:
    attempt = session.get(DictationAttempt, attempt_id)
    if attempt is None or attempt.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Attempt not found")
    return attempt


@router.post("/check", response_model=AttemptRead, status_code=status.HTTP_201_CREATED)
def check_answer(
    request: CheckRequest,
    user: CurrentUser,
    session: SessionDep,
    ai: AIClientDep,
    lemmatizer: LemmatizerDep,
) -> AttemptRead:
    sentence, _clip = get_sentence_or_404(session, user, request.sentence_id)
    outcome = record_attempt(
        session,
        sentence,
        request.answer,
        context=request.context,
        cycle_session_id=request.session_id,
        hints=request.hints.model_dump(),
        replay_count=request.replay_count,
        playback_speed=request.playback_speed,
        duration_s=request.duration_s,
        # Both are optional refinements; the rules work without them.
        lemmatize=lemmatizer.lemmas if lemmatizer else None,
        judge_equivalent=make_equivalence_judge(session, ai) if ai else None,
    )
    read = attempt_to_read(session, outcome.attempt)
    read.queued_for_review = outcome.queued_for_review
    if outcome.review is not None:
        read.review = ReviewInfo(
            rating=outcome.review.rating,
            next_due=outcome.review.next_due,
            interval_days=outcome.review.interval_days,
        )
    return read


class Reduction(BaseModel):
    spoken: str
    written: str
    note: str


class EndingNote(BaseModel):
    word: str
    explanation: str


class Explanation(BaseModel):
    """Claude's answer to "why did I get this wrong?"."""

    written_finnish: str
    reductions: list[Reduction]
    endings: list[EndingNote]
    listening_tip: str
    english: str


@router.post("/attempts/{attempt_id}/explain", response_model=Explanation)
def explain_attempt(
    attempt_id: int, user: CurrentUser, session: SessionDep, ai: AIClientDep
) -> dict[str, Any]:
    attempt = get_attempt_or_404(session, user, attempt_id)
    if ai is None:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Explanations need an Anthropic API key. Add ANTHROPIC_API_KEY to .env.",
        )
    try:
        return tasks.explain_attempt(
            session, ai, attempt.reference_text, attempt.answer_text, attempt.diff
        )
    except AIError as failure:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(failure)) from failure


@router.post("/attempts/{attempt_id}/discard", response_model=AttemptRead)
def discard_attempt(attempt_id: int, user: CurrentUser, session: SessionDep) -> AttemptRead:
    """Mark an attempt as not counting, because the transcript itself was wrong.

    The attempt is kept for the record, but its errors are removed so they do
    not show up in statistics or schedule a review.
    """
    attempt = get_attempt_or_404(session, user, attempt_id)
    if attempt.counted:
        undo_attempt(session, attempt)
    attempt.counted = False
    session.add(attempt)
    session.exec(delete(AttemptError).where(col(AttemptError.attempt_id) == attempt.id))
    session.commit()
    session.refresh(attempt)
    return attempt_to_read(session, attempt)
