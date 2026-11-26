import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.config import Settings
from app.deps import ensure_default_user
from app.models import AttemptError, Clip, DictationAttempt, Sentence


@pytest.fixture
def sentence_id(session: Session, settings: Settings) -> int:
    user = ensure_default_user(session, settings)
    clip = Clip(user_id=user.id, title="Testi", source_type="upload", status="ready", duration_s=9)
    session.add(clip)
    session.flush()
    text = "Mä oon menossa kauppaan."
    sentence = Sentence(
        user_id=user.id,
        clip_id=clip.id,
        position=0,
        start_s=0.0,
        end_s=2.0,
        text=text,
        original_text=text,
        words=[],
    )
    session.add(sentence)
    session.commit()
    return sentence.id


def check(client: TestClient, sentence_id: int, answer: str, **extra) -> dict:
    response = client.post(
        "/api/dictation/check", json={"sentence_id": sentence_id, "answer": answer, **extra}
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_a_perfect_answer_passes(client, sentence_id) -> None:
    body = check(client, sentence_id, "mä oon menossa kauppaan")
    assert body["accuracy"] == 1.0
    assert body["passed"] is True
    assert body["threshold"] == 0.85
    assert body["error_counts"] == {}
    assert [word["kind"] for word in body["words"]] == ["correct"] * 4


def test_errors_are_classified_counted_and_stored(client, sentence_id, session: Session) -> None:
    body = check(
        client,
        sentence_id,
        "Minä oon menosa kaupassa",
        hints={"word_count": True, "first_letters": False, "revealed_words": 1},
        replay_count=3,
        playback_speed=0.85,
        duration_s=41.5,
    )

    assert body["accuracy"] == 0.5
    assert body["passed"] is False
    assert body["error_counts"] == {"consonant_length": 1, "wrong_ending": 1}
    assert body["words"][0]["kind"] == "equivalent"
    assert body["reference_text"] == "Mä oon menossa kauppaan."

    attempt = session.exec(select(DictationAttempt)).one()
    assert attempt.replay_count == 3
    assert attempt.playback_speed == 0.85
    assert attempt.hints == {"word_count": True, "first_letters": False, "revealed_words": 1}
    assert attempt.context == "practice"
    errors = session.exec(select(AttemptError).order_by(AttemptError.position)).all()
    assert [(error.category, error.expected, error.actual) for error in errors] == [
        ("consonant_length", "menossa", "menosa"),
        ("wrong_ending", "kauppaan.", "kaupassa"),
    ]


def test_the_threshold_from_settings_decides_passing(client, sentence_id) -> None:
    client.patch("/api/settings", json={"review_accuracy_threshold": 0.5})
    assert check(client, sentence_id, "Minä oon menosa kaupassa")["passed"] is True


def test_discarding_an_attempt_keeps_it_but_removes_its_errors(
    client, sentence_id, session: Session
) -> None:
    attempt_id = check(client, sentence_id, "mä oon menosa kaupan")["id"]

    body = client.post(f"/api/dictation/attempts/{attempt_id}/discard").json()

    assert body["counted"] is False
    assert session.exec(select(AttemptError)).all() == []
    assert len(session.exec(select(DictationAttempt)).all()) == 1


def test_an_attempt_keeps_its_reference_text_after_the_transcript_is_edited(
    client, sentence_id, session: Session
) -> None:
    check(client, sentence_id, "mä oon menossa kauppaan")
    client.patch(f"/api/sentences/{sentence_id}", json={"text": "Mä oon menossa kotiin."})

    attempt = session.exec(select(DictationAttempt)).one()
    assert attempt.reference_text == "Mä oon menossa kauppaan."


def test_unknown_sentence_or_attempt_is_404(client, sentence_id) -> None:
    response = client.post("/api/dictation/check", json={"sentence_id": 999, "answer": "x"})
    assert response.status_code == 404
    assert client.post("/api/dictation/attempts/999/discard").status_code == 404
