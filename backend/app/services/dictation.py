"""Checking a dictation answer and recording the attempt."""

from dataclasses import dataclass
from typing import Any

from sqlmodel import Session

from app.ai import tasks
from app.ai.client import AIClient, AIError
from app.finnish.align import similarity
from app.finnish.dictation import (
    DictationResult,
    EquivalenceJudge,
    Lemmatizer,
    check_dictation,
)
from app.models import AttemptError, DictationAttempt, Sentence, UserSettings
from app.models.enums import AttemptContext
from app.services import review
from app.services.listening import add_intensive_time
from app.services.review import ReviewOutcome


@dataclass
class AttemptOutcome:
    """A checked attempt and what it did to the review schedule."""

    attempt: DictationAttempt
    result: DictationResult
    # Set when the attempt was itself a review.
    review: ReviewOutcome | None = None
    # True when this attempt put the sentence into the review queue for the first time.
    queued_for_review: bool = False


def passing_threshold(session: Session, user_id: int) -> float:
    return session.get_one(UserSettings, user_id).review_accuracy_threshold


def record_attempt(
    session: Session,
    sentence: Sentence,
    answer: str,
    *,
    context: str,
    cycle_session_id: int | None = None,
    hints: dict[str, Any] | None = None,
    replay_count: int = 0,
    playback_speed: float = 1.0,
    duration_s: float | None = None,
    lemmatize: Lemmatizer | None = None,
    judge_equivalent: EquivalenceJudge | None = None,
) -> "AttemptOutcome":
    """Check `answer` against the sentence and save the attempt with its errors."""
    result = check_dictation(sentence.text, answer, lemmatize, judge_equivalent)

    attempt = DictationAttempt(
        user_id=sentence.user_id,
        sentence_id=sentence.id,
        clip_id=sentence.clip_id,
        session_id=cycle_session_id,
        context=context,
        answer_text=answer.strip(),
        reference_text=sentence.text,
        accuracy=result.accuracy,
        diff=result.to_json(),
        hints=hints or {},
        replay_count=replay_count,
        playback_speed=playback_speed,
        duration_s=duration_s,
    )
    session.add(attempt)
    session.flush()

    # One row per category per wrong word, so errors can be counted over time.
    for word in result.errors:
        for category in word.categories:
            session.add(
                AttemptError(
                    user_id=sentence.user_id,
                    attempt_id=attempt.id,
                    category=category,
                    expected=word.expected,
                    actual=word.actual,
                    position=word.reference_index,
                )
            )
    # Time spent on dictation is intensive listening. Inside a listening cycle
    # the session already reports its own active time, so it is not added twice.
    if context != AttemptContext.CYCLE and duration_s:
        add_intensive_time(session, sentence.user_id, sentence.clip_id, duration_s)

    # Spaced repetition: a review reschedules the sentence's card; a failed
    # dictation anywhere else puts the sentence into the review queue.
    threshold = passing_threshold(session, sentence.user_id)
    outcome = AttemptOutcome(attempt=attempt, result=result)
    if context == AttemptContext.REVIEW:
        card, _created = review.ensure_card(session, sentence)
        rating = review.rating_for(result.accuracy, threshold, hints or {}, replay_count)
        outcome.review = review.apply_review(session, card, attempt, rating)
    elif result.accuracy < threshold:
        _card, outcome.queued_for_review = review.ensure_card(session, sentence)

    session.commit()
    session.refresh(attempt)
    return outcome


# Asking Claude costs money, so the judge is only consulted for plausible pairs.
MIN_SIMILARITY_TO_ASK = 0.5
MAX_QUESTIONS_PER_ATTEMPT = 3


def make_equivalence_judge(session: Session, ai: AIClient) -> EquivalenceJudge:
    """A judge for spoken/written variants that the built-in table does not know.

    It only asks Claude about pairs that look alike (variants of one word share
    most of their letters), at most a few times per attempt, and it treats any
    failure as "not equivalent" so a network problem never blocks a dictation.
    """
    asked = 0

    def judge(reference: str, answer: str) -> bool:
        nonlocal asked
        if asked >= MAX_QUESTIONS_PER_ATTEMPT:
            return False
        if similarity(reference, answer) < MIN_SIMILARITY_TO_ASK:
            return False
        asked += 1
        try:
            return tasks.judge_equivalent(session, ai, reference, answer)
        except AIError:
            return False

    return judge
