"""Spaced repetition of sentences I got wrong, scheduled with FSRS.

A sentence gets a review card the first time a dictation of it falls below
the accuracy threshold. Reviewing means dictating the sentence again; how
well that goes decides when it comes back.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from fsrs import Card, Rating, Scheduler
from sqlmodel import Session, select

from app.models import DictationAttempt, ReviewCard, ReviewLog, Sentence
from app.models.base import utcnow

# Intervals are whole days: there are no minute-long "learning steps", because
# typing a sentence again a minute after seeing the answer tests memory of the
# answer, not listening.
SCHEDULER = Scheduler(learning_steps=(), relearning_steps=())

# A sentence that was just failed comes up for its first review the next day.
FIRST_REVIEW_DELAY = timedelta(hours=20)

# At or above this accuracy, with no hints, a review counts as "good" rather than "hard".
GOOD_ACCURACY = 0.95

RATING_NAMES = {
    Rating.Again: "again",
    Rating.Hard: "hard",
    Rating.Good: "good",
    Rating.Easy: "easy",
}


@dataclass
class ReviewOutcome:
    """What a review did to a card."""

    rating: str
    next_due: datetime
    interval_days: float


def rating_for(
    accuracy: float, threshold: float, hints: dict[str, Any], replay_count: int
) -> Rating:
    """Turn the result of a review dictation into an FSRS rating.

    again: below the passing threshold
    hard:  passed, but with mistakes or with help from hints
    good:  (nearly) perfect without hints
    easy:  perfect, without hints, on the first listen
    """
    used_hints = bool(
        hints.get("word_count") or hints.get("first_letters") or hints.get("revealed_words")
    )
    if accuracy < threshold:
        return Rating.Again
    if used_hints or accuracy < GOOD_ACCURACY:
        return Rating.Hard
    if accuracy >= 1.0 and replay_count == 0:
        return Rating.Easy
    return Rating.Good


def get_card(session: Session, sentence_id: int) -> ReviewCard | None:
    return session.exec(select(ReviewCard).where(ReviewCard.sentence_id == sentence_id)).first()


def ensure_card(session: Session, sentence: Sentence) -> tuple[ReviewCard, bool]:
    """The sentence's review card, creating it if needed. Returns (card, created)."""
    card = get_card(session, sentence.id)
    if card is not None:
        return card, False
    due = utcnow() + FIRST_REVIEW_DELAY
    card = ReviewCard(
        user_id=sentence.user_id,
        sentence_id=sentence.id,
        due=due,
        scheduler_state={},
    )
    session.add(card)
    session.flush()
    return card, True


def _fsrs_card(card: ReviewCard) -> Card:
    """The FSRS view of a card. A card never reviewed has no stored state yet."""
    if card.scheduler_state:
        return Card.from_dict(card.scheduler_state)
    return Card()


def apply_review(
    session: Session, card: ReviewCard, attempt: DictationAttempt, rating: Rating
) -> ReviewOutcome:
    """Reschedule a card after a review, and log it so it can be undone."""
    now = utcnow()
    session.add(
        ReviewLog(
            user_id=card.user_id,
            card_id=card.id,
            attempt_id=attempt.id,
            rating=int(rating),
            reviewed_at=now,
            previous_state=card.scheduler_state,
            previous_due=card.due,
        )
    )
    updated, _log = SCHEDULER.review_card(_fsrs_card(card), rating, review_datetime=now)
    card.scheduler_state = updated.to_dict()
    card.due = updated.due
    card.reps += 1
    if rating == Rating.Again:
        card.lapses += 1
    session.add(card)
    return ReviewOutcome(
        rating=RATING_NAMES[rating],
        next_due=updated.due,
        interval_days=round((updated.due - now).total_seconds() / 86400, 1),
    )


def undo_attempt(session: Session, attempt: DictationAttempt) -> None:
    """Take back what an attempt did to the review schedule.

    Used when the attempt is discarded because the transcript was wrong: a
    review is rolled back to the card's earlier state, and a card that exists
    only because of this attempt is removed.
    """
    if attempt.sentence_id is None:
        return
    card = get_card(session, attempt.sentence_id)
    if card is None:
        return

    log = session.exec(select(ReviewLog).where(ReviewLog.attempt_id == attempt.id)).first()
    if log is not None:
        card.scheduler_state = log.previous_state
        card.due = log.previous_due or utcnow()
        card.reps = max(card.reps - 1, 0)
        if log.rating == int(Rating.Again):
            card.lapses = max(card.lapses - 1, 0)
        session.add(card)
        session.delete(log)
    elif card.reps == 0:
        # Never reviewed: the card was only created by a failed attempt.
        session.delete(card)
