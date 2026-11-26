"""Spaced repetition: when cards are created, how reviews are rated and scheduled."""

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from fsrs import Rating, Scheduler
from sqlmodel import Session, select

from app.config import Settings
from app.deps import ensure_default_user
from app.models import Clip, ReviewCard, ReviewLog, Sentence
from app.models.base import utcnow
from app.services import review
from app.services.review import rating_for

TEXT = "Mä oon menossa kauppaan."
WRONG = "mä oon"  # 50%
PERFECT = "mä oon menossa kauppaan"

NO_HINTS = {"word_count": False, "first_letters": False, "revealed_words": 0}


@pytest.fixture(autouse=True)
def exact_intervals(monkeypatch: pytest.MonkeyPatch) -> None:
    """FSRS normally varies intervals a little at random; switch that off for tests."""
    monkeypatch.setattr(
        review, "SCHEDULER", Scheduler(learning_steps=(), relearning_steps=(), enable_fuzzing=False)
    )


@pytest.fixture
def sentence_id(session: Session, settings: Settings) -> int:
    user = ensure_default_user(session, settings)
    clip = Clip(user_id=user.id, title="Arki", source_type="upload", status="ready", duration_s=9)
    session.add(clip)
    session.flush()
    sentence = Sentence(
        user_id=user.id, clip_id=clip.id, position=0, start_s=0.0, end_s=2.0,
        text=TEXT, original_text=TEXT, words=[],
    )  # fmt: skip
    session.add(sentence)
    session.commit()
    return sentence.id


def dictate(client: TestClient, sentence_id: int, answer: str, context: str = "practice", **extra):
    response = client.post(
        "/api/dictation/check",
        json={"sentence_id": sentence_id, "answer": answer, "context": context, **extra},
    )
    assert response.status_code == 201, response.text
    return response.json()


def make_due(session: Session) -> None:
    """Pretend time has passed: every card becomes due now.

    The last review is moved back by the same amount, so that FSRS sees the
    whole interval as having elapsed (as it would in real use).
    """
    session.expire_all()
    for card in session.exec(select(ReviewCard)).all():
        shift = card.due - utcnow() + timedelta(minutes=1)
        card.due = card.due - shift
        if card.scheduler_state:
            state = dict(card.scheduler_state)
            state["due"] = (datetime.fromisoformat(state["due"]) - shift).isoformat()
            state["last_review"] = (
                datetime.fromisoformat(state["last_review"]) - shift
            ).isoformat()
            card.scheduler_state = state
        session.add(card)
    session.commit()


# --- Rating ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("accuracy", "hints", "replays", "expected"),
    [
        (0.5, NO_HINTS, 0, Rating.Again),
        (0.84, NO_HINTS, 0, Rating.Again),
        (0.85, NO_HINTS, 0, Rating.Hard),
        (0.9, NO_HINTS, 3, Rating.Hard),
        (1.0, {**NO_HINTS, "word_count": True}, 0, Rating.Hard),
        (1.0, {**NO_HINTS, "revealed_words": 2}, 0, Rating.Hard),
        (0.96, NO_HINTS, 0, Rating.Good),
        (1.0, NO_HINTS, 2, Rating.Good),
        (1.0, NO_HINTS, 0, Rating.Easy),
    ],
)
def test_rating_for(accuracy: float, hints: dict, replays: int, expected: Rating) -> None:
    assert rating_for(accuracy, 0.85, hints, replays) == expected


# --- Entering the queue ------------------------------------------------------


def test_a_failed_dictation_queues_the_sentence_for_tomorrow(client, sentence_id) -> None:
    body = dictate(client, sentence_id, WRONG)
    assert body["passed"] is False
    assert body["queued_for_review"] is True

    summary = client.get("/api/review/summary").json()
    assert summary["total_cards"] == 1
    assert summary["due_count"] == 0, "not due on the same day"
    assert summary["next_due_at"] is not None
    assert client.get("/api/review/queue").json() == []


def test_a_passed_dictation_does_not_queue_anything(client, sentence_id) -> None:
    body = dictate(client, sentence_id, PERFECT)
    assert body["queued_for_review"] is False
    assert client.get("/api/review/summary").json()["total_cards"] == 0


def test_failing_twice_keeps_one_card(client, sentence_id, session: Session) -> None:
    dictate(client, sentence_id, WRONG)
    second = dictate(client, sentence_id, WRONG, context="cycle")
    assert second["queued_for_review"] is False, "it was already queued"
    assert len(session.exec(select(ReviewCard)).all()) == 1


# --- Reviewing ---------------------------------------------------------------


def test_due_cards_appear_in_the_queue_with_their_sentence(
    client, sentence_id, session: Session
) -> None:
    dictate(client, sentence_id, WRONG)
    make_due(session)

    assert client.get("/api/review/summary").json()["due_count"] == 1
    queue = client.get("/api/review/queue").json()
    assert len(queue) == 1
    assert queue[0]["sentence"]["id"] == sentence_id
    assert queue[0]["sentence"]["text"] == TEXT
    assert queue[0]["clip_title"] == "Arki"
    assert (queue[0]["reps"], queue[0]["lapses"]) == (0, 0)


def test_a_good_review_pushes_the_card_days_ahead(client, sentence_id, session: Session) -> None:
    dictate(client, sentence_id, WRONG)
    make_due(session)

    body = dictate(client, sentence_id, PERFECT, context="review", replay_count=1)

    assert body["review"]["rating"] == "good"
    assert body["review"]["interval_days"] >= 1
    assert body["queued_for_review"] is False
    summary = client.get("/api/review/summary").json()
    assert (summary["due_count"], summary["reviewed_today"]) == (0, 1)
    session.expire_all()
    card = session.exec(select(ReviewCard)).one()
    assert (card.reps, card.lapses) == (1, 0)


def test_intervals_grow_with_success_and_shrink_after_a_lapse(
    client, sentence_id, session: Session
) -> None:
    dictate(client, sentence_id, WRONG)

    intervals = []
    for answer in (PERFECT, PERFECT, PERFECT, WRONG):
        make_due(session)
        outcome = dictate(client, sentence_id, answer, context="review", replay_count=1)
        intervals.append(outcome["review"]["interval_days"])

    first, second, third, after_lapse = intervals
    assert first < second < third
    assert after_lapse < third
    session.expire_all()
    card = session.exec(select(ReviewCard)).one()
    assert (card.reps, card.lapses) == (4, 1)


def test_easy_is_scheduled_further_out_than_hard(client, sentence_id, session: Session) -> None:
    dictate(client, sentence_id, WRONG)
    make_due(session)
    hard = dictate(
        client, sentence_id, PERFECT, context="review",
        hints={"word_count": True, "first_letters": False, "revealed_words": 0},
    )  # fmt: skip
    client.post(f"/api/dictation/attempts/{hard['id']}/discard")  # undo, then try the other way
    easy = dictate(client, sentence_id, PERFECT, context="review")

    assert hard["review"]["rating"] == "hard"
    assert easy["review"]["rating"] == "easy"
    assert easy["review"]["interval_days"] > hard["review"]["interval_days"]


def test_reviewing_a_sentence_without_a_card_creates_one(client, sentence_id) -> None:
    body = dictate(client, sentence_id, PERFECT, context="review")
    assert body["review"] is not None
    assert client.get("/api/review/summary").json()["total_cards"] == 1


# --- Undoing -----------------------------------------------------------------


def test_discarding_the_attempt_that_queued_a_sentence_removes_the_card(
    client, sentence_id
) -> None:
    attempt = dictate(client, sentence_id, WRONG)
    client.post(f"/api/dictation/attempts/{attempt['id']}/discard")
    assert client.get("/api/review/summary").json()["total_cards"] == 0


def test_discarding_a_review_restores_the_card_as_it_was(
    client, sentence_id, session: Session
) -> None:
    dictate(client, sentence_id, WRONG)
    make_due(session)
    good = dictate(client, sentence_id, PERFECT, context="review", replay_count=1)

    make_due(session)
    session.expire_all()
    before_second = session.exec(select(ReviewCard)).one().model_dump()
    lapse = dictate(client, sentence_id, WRONG, context="review")
    client.post(f"/api/dictation/attempts/{lapse['id']}/discard")

    session.expire_all()
    restored = session.exec(select(ReviewCard)).one().model_dump()
    assert restored["scheduler_state"] == before_second["scheduler_state"]
    assert restored["due"] == before_second["due"]
    assert (restored["reps"], restored["lapses"]) == (1, 0)
    assert len(session.exec(select(ReviewLog)).all()) == 1
    assert good["review"]["rating"] == "good"


def test_discarding_twice_only_undoes_once(client, sentence_id, session: Session) -> None:
    dictate(client, sentence_id, WRONG)
    make_due(session)
    first = dictate(client, sentence_id, PERFECT, context="review", replay_count=1)
    make_due(session)
    second = dictate(client, sentence_id, PERFECT, context="review", replay_count=1)

    client.post(f"/api/dictation/attempts/{second['id']}/discard")
    client.post(f"/api/dictation/attempts/{second['id']}/discard")

    session.expire_all()
    assert session.exec(select(ReviewCard)).one().reps == 1
    assert first["review"] is not None


# --- Housekeeping ------------------------------------------------------------


def test_a_card_can_be_removed_from_review(client, sentence_id, session: Session) -> None:
    dictate(client, sentence_id, WRONG)
    card_id = session.exec(select(ReviewCard)).one().id

    assert client.delete(f"/api/review/cards/{card_id}").status_code == 204
    assert client.get("/api/review/summary").json()["total_cards"] == 0
    assert client.delete(f"/api/review/cards/{card_id}").status_code == 404


def test_editing_the_transcript_resets_the_card(client, sentence_id, session: Session) -> None:
    dictate(client, sentence_id, WRONG)
    make_due(session)
    dictate(client, sentence_id, PERFECT, context="review", replay_count=1)

    client.patch(f"/api/sentences/{sentence_id}", json={"text": "Mä oon menossa kotiin."})

    session.expire_all()
    card = session.exec(select(ReviewCard)).one()
    assert (card.reps, card.scheduler_state) == (0, {})
    assert client.get("/api/review/summary").json()["due_count"] == 1


def test_deleting_a_clip_removes_its_cards(client, sentence_id, session: Session) -> None:
    dictate(client, sentence_id, WRONG)
    clip_id = session.exec(select(Clip)).one().id
    client.delete(f"/api/clips/{clip_id}")
    assert client.get("/api/review/summary").json()["total_cards"] == 0
