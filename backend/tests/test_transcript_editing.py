"""The transcript editor's API: fix text, nudge, merge, split."""

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.config import Settings
from app.deps import ensure_default_user
from app.models import Clip, ReviewCard, Sentence, SentenceFlag
from app.models.study import CycleSession


def word(text: str, start: float, end: float) -> dict:
    return {"text": text, "start": start, "end": end, "prob": 0.9}


@pytest.fixture
def clip_id(session: Session, settings: Settings) -> int:
    """A ready clip with three sentences."""
    user = ensure_default_user(session, settings)
    clip = Clip(user_id=user.id, title="Testi", source_type="upload", status="ready", duration_s=10)
    session.add(clip)
    session.flush()
    rows = [
        ("Moi vaan.", [word("Moi", 0.0, 0.4), word("vaan.", 0.4, 1.0)]),
        (
            "Mä oon menossa kauttaan.",
            [
                word("Mä", 2.0, 2.2),
                word("oon", 2.2, 2.5),
                word("menossa", 2.5, 3.1),
                word("kauttaan.", 3.1, 3.8),
            ],
        ),
        ("Nähdään!", [word("Nähdään!", 5.0, 5.8)]),
    ]
    for position, (text, words) in enumerate(rows):
        session.add(
            Sentence(
                user_id=user.id,
                clip_id=clip.id,
                position=position,
                start_s=words[0]["start"],
                end_s=words[-1]["end"],
                text=text,
                original_text=text,
                words=words,
            )
        )
    session.commit()
    return clip.id


def sentences(client: TestClient, clip_id: int) -> list[dict]:
    return client.get(f"/api/clips/{clip_id}").json()["sentences"]


def texts(body: dict) -> list[str]:
    return [sentence["text"] for sentence in body["sentences"]]


def test_fixing_a_word_keeps_timings_and_marks_the_sentence_edited(client, clip_id) -> None:
    target = sentences(client, clip_id)[1]
    body = client.patch(
        f"/api/sentences/{target['id']}", json={"text": "  Mä oon menossa   kauppaan. "}
    ).json()

    fixed = body["sentences"][1]
    assert fixed["text"] == "Mä oon menossa kauppaan."
    assert fixed["edited"] is True
    assert fixed["words"][3] == {"text": "kauppaan.", "start": 3.1, "end": 3.8, "prob": 0.9}
    assert body["sentences"][0]["edited"] is False


def test_empty_text_is_refused(client, clip_id) -> None:
    target = sentences(client, clip_id)[0]
    response = client.patch(f"/api/sentences/{target['id']}", json={"text": "   "})
    assert response.status_code == 422
    assert "Merge" in response.json()["detail"]


def test_nudging_boundaries(client, clip_id) -> None:
    target = sentences(client, clip_id)[1]
    body = client.patch(
        f"/api/sentences/{target['id']}", json={"start_s": 1.85, "end_s": 3.95}
    ).json()
    nudged = body["sentences"][1]
    assert (nudged["start_s"], nudged["end_s"]) == (1.85, 3.95)
    assert nudged["edited"] is True
    assert nudged["words"][0]["start"] == 2.0, "word times do not move with the boundary"


def test_pulling_a_boundary_in_clamps_the_words_inside_it(client, clip_id) -> None:
    target = sentences(client, clip_id)[1]
    body = client.patch(f"/api/sentences/{target['id']}", json={"start_s": 2.3}).json()
    words = body["sentences"][1]["words"]
    assert words[0]["start"] == 2.3
    assert words[0]["end"] == 2.3
    assert words[1]["start"] == 2.3


def test_boundaries_cannot_cross_or_leave_the_clip(client, clip_id) -> None:
    target = sentences(client, clip_id)[1]
    crossed = client.patch(f"/api/sentences/{target['id']}", json={"start_s": 3.8, "end_s": 3.8})
    assert crossed.status_code == 422

    body = client.patch(f"/api/sentences/{target['id']}", json={"end_s": 99}).json()
    assert body["sentences"][1]["end_s"] == 10, "clamped to the clip's length"


def test_merge_with_next(client, clip_id) -> None:
    first = sentences(client, clip_id)[0]
    body = client.post(f"/api/sentences/{first['id']}/merge-next").json()

    assert texts(body) == ["Moi vaan. Mä oon menossa kauttaan.", "Nähdään!"]
    merged = body["sentences"][0]
    assert (merged["start_s"], merged["end_s"]) == (0.0, 3.8)
    assert len(merged["words"]) == 6
    assert [sentence["position"] for sentence in body["sentences"]] == [0, 1]
    assert body["sentence_count"] == 2


def test_the_last_sentence_cannot_be_merged_forward(client, clip_id) -> None:
    last = sentences(client, clip_id)[2]
    assert client.post(f"/api/sentences/{last['id']}/merge-next").status_code == 409


def test_split(client, clip_id) -> None:
    target = sentences(client, clip_id)[1]
    body = client.post(f"/api/sentences/{target['id']}/split", json={"word_index": 2}).json()

    assert texts(body) == ["Moi vaan.", "Mä oon", "menossa kauttaan.", "Nähdään!"]
    first, second = body["sentences"][1], body["sentences"][2]
    assert first["id"] == target["id"], "the first part keeps the original id"
    assert (first["start_s"], first["end_s"]) == (2.0, 2.5)
    assert (second["start_s"], second["end_s"]) == (2.5, 3.8)
    assert [sentence["position"] for sentence in body["sentences"]] == [0, 1, 2, 3]


@pytest.mark.parametrize("word_index", [4, 9])
def test_split_must_fall_between_two_words(client, clip_id, word_index: int) -> None:
    target = sentences(client, clip_id)[1]
    response = client.post(f"/api/sentences/{target['id']}/split", json={"word_index": word_index})
    assert response.status_code == 422


def test_split_then_merge_restores_the_sentence(client, clip_id) -> None:
    target = sentences(client, clip_id)[1]
    client.post(f"/api/sentences/{target['id']}/split", json={"word_index": 2})
    body = client.post(f"/api/sentences/{target['id']}/merge-next").json()
    assert texts(body) == ["Moi vaan.", "Mä oon menossa kauttaan.", "Nähdään!"]
    assert (body["sentences"][1]["start_s"], body["sentences"][1]["end_s"]) == (2.0, 3.8)


def test_words_per_minute_follows_edits(client, clip_id) -> None:
    target = sentences(client, clip_id)[2]
    before = client.patch(f"/api/sentences/{target['id']}", json={"end_s": 5.8}).json()
    # 7 words over 1.0 + 1.8 + 0.8 seconds.
    assert before["words_per_minute"] == pytest.approx(7 / (3.6 / 60), abs=0.1)

    after = client.patch(f"/api/sentences/{target['id']}", json={"text": "Nähdään taas huomenna!"})
    assert after.json()["words_per_minute"] == pytest.approx(9 / (3.6 / 60), abs=0.1)


def test_merge_resets_the_review_card_and_carries_flags_over(
    client, clip_id, session: Session
) -> None:
    rows = session.exec(select(Sentence).order_by(Sentence.position)).all()
    first, second = rows[0], rows[1]
    cycle = CycleSession(user_id=first.user_id, clip_id=clip_id)
    session.add(cycle)
    session.flush()
    session.add(SentenceFlag(user_id=first.user_id, session_id=cycle.id, sentence_id=second.id))
    session.add(
        ReviewCard(user_id=first.user_id, sentence_id=first.id, reps=4, scheduler_state={"x": 1})
    )
    session.add(ReviewCard(user_id=first.user_id, sentence_id=second.id, reps=2))
    session.commit()

    client.post(f"/api/sentences/{first.id}/merge-next")
    session.expire_all()

    cards = session.exec(select(ReviewCard)).all()
    assert len(cards) == 1, "the second sentence's card goes with it"
    assert cards[0].sentence_id == first.id
    assert (cards[0].reps, cards[0].scheduler_state) == (0, {})
    flags = session.exec(select(SentenceFlag)).all()
    assert [flag.sentence_id for flag in flags] == [first.id], "the hard flag moved over"


def test_unknown_sentence_is_404(client, clip_id) -> None:
    assert client.patch("/api/sentences/999", json={"text": "x"}).status_code == 404
