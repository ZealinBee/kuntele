"""The review queue: sentences that are due to be dictated again."""

from datetime import datetime, time
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import func
from sqlmodel import col, select

from app.api.clips import SentenceRead
from app.deps import CurrentUser, SessionDep
from app.models import Clip, ReviewCard, ReviewLog, Sentence
from app.models.base import utcnow

router = APIRouter(prefix="/review", tags=["review"])


class ReviewSummary(BaseModel):
    # Cards that can be reviewed now.
    due_count: int
    total_cards: int
    # When the next card becomes due, if none is due now.
    next_due_at: datetime | None
    reviewed_today: int


class ReviewItem(BaseModel):
    card_id: int
    due: datetime
    # Times reviewed, and times failed in review.
    reps: int
    lapses: int
    clip_id: int
    clip_title: str
    sentence: SentenceRead


def _due_cards(user_id: int):
    return select(ReviewCard).where(
        ReviewCard.user_id == user_id,
        col(ReviewCard.suspended).is_(False),
        ReviewCard.due <= utcnow(),
    )


@router.get("/summary", response_model=ReviewSummary)
def review_summary(user: CurrentUser, session: SessionDep) -> ReviewSummary:
    due_count = session.exec(select(func.count()).select_from(_due_cards(user.id).subquery())).one()
    total = session.exec(
        select(func.count()).select_from(ReviewCard).where(ReviewCard.user_id == user.id)
    ).one()
    next_due = session.exec(
        select(func.min(ReviewCard.due)).where(
            ReviewCard.user_id == user.id,
            col(ReviewCard.suspended).is_(False),
            ReviewCard.due > utcnow(),
        )
    ).one()
    # "Today" by the server's local calendar day, as for the listening log.
    start_of_today = datetime.combine(datetime.now().date(), time.min).astimezone()
    reviewed_today = session.exec(
        select(func.count())
        .select_from(ReviewLog)
        .where(ReviewLog.user_id == user.id, ReviewLog.reviewed_at >= start_of_today)
    ).one()
    return ReviewSummary(
        due_count=due_count,
        total_cards=total,
        next_due_at=next_due if due_count == 0 else None,
        reviewed_today=reviewed_today,
    )


@router.get("/queue", response_model=list[ReviewItem])
def review_queue(
    user: CurrentUser,
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[ReviewItem]:
    """Due cards with their sentences, the longest overdue first."""
    rows = session.exec(
        select(ReviewCard, Sentence, Clip.title)
        .join(Sentence, col(Sentence.id) == col(ReviewCard.sentence_id))
        .join(Clip, col(Clip.id) == col(Sentence.clip_id))
        .where(
            ReviewCard.user_id == user.id,
            col(ReviewCard.suspended).is_(False),
            ReviewCard.due <= utcnow(),
        )
        .order_by(col(ReviewCard.due))
        .limit(limit)
    ).all()
    return [
        ReviewItem(
            card_id=card.id,
            due=card.due,
            reps=card.reps,
            lapses=card.lapses,
            clip_id=sentence.clip_id,
            clip_title=clip_title,
            sentence=SentenceRead(**sentence.model_dump()),
        )
        for card, sentence, clip_title in rows
    ]


@router.delete("/cards/{card_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_card(card_id: int, user: CurrentUser, session: SessionDep) -> None:
    """Take a sentence out of review for good."""
    card = session.get(ReviewCard, card_id)
    if card is None or card.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Review card not found")
    session.delete(card)
    session.commit()
