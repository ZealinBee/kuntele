"""Checking a dictation answer and recording the attempt."""

from typing import Any

from sqlmodel import Session

from app.finnish.dictation import (
    DictationResult,
    EquivalenceJudge,
    Lemmatizer,
    check_dictation,
)
from app.models import AttemptError, DictationAttempt, Sentence, UserSettings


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
) -> tuple[DictationAttempt, DictationResult]:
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
    session.commit()
    session.refresh(attempt)
    return attempt, result
