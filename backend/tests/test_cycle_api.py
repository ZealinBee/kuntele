"""The listening cycle: sessions, flags, time tracking, completion."""

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.config import Settings
from app.deps import ensure_default_user
from app.models import Clip, CycleSession, ListeningLog, Sentence


@pytest.fixture
def clip_id(session: Session, settings: Settings) -> int:
    user = ensure_default_user(session, settings)
    clip = Clip(user_id=user.id, title="Arki", source_type="upload", status="ready", duration_s=9)
    session.add(clip)
    session.flush()
    for position, text in enumerate(["Moi vaan.", "Mä oon menossa kauppaan.", "Nähdään!"]):
        session.add(
            Sentence(
                user_id=user.id, clip_id=clip.id, position=position,
                start_s=position * 3.0, end_s=position * 3.0 + 2.0,
                text=text, original_text=text, words=[],
            )
        )  # fmt: skip
    session.commit()
    return clip.id


def sentence_ids(client: TestClient, clip_id: int) -> list[int]:
    return [s["id"] for s in client.get(f"/api/clips/{clip_id}").json()["sentences"]]


def start(client: TestClient, clip_id: int) -> dict:
    response = client.post(f"/api/clips/{clip_id}/session")
    assert response.status_code == 200, response.text
    return response.json()


def test_starting_a_session_begins_at_the_gist_step(client, clip_id) -> None:
    body = start(client, clip_id)
    assert body["step"] == "gist"
    assert body["status"] == "active"
    assert body["flagged_sentence_ids"] == []
    assert body["dictation_accuracy"] is None
    assert client.get(f"/api/clips/{clip_id}").json()["study_status"] == "in_progress"


def test_no_session_to_resume_at_first(client, clip_id) -> None:
    assert client.get(f"/api/clips/{clip_id}/session").json() is None


def test_a_paused_session_is_resumed_not_replaced(client, clip_id) -> None:
    first = start(client, clip_id)
    client.patch(
        f"/api/sessions/{first['id']}",
        json={"step": "reveal", "gist": "  Kaupassa käynti ", "status": "paused"},
    )

    waiting = client.get(f"/api/clips/{clip_id}/session").json()
    assert (waiting["step"], waiting["status"], waiting["gist"]) == (
        "reveal",
        "paused",
        "Kaupassa käynti",
    )

    resumed = start(client, clip_id)
    assert resumed["id"] == first["id"]
    assert resumed["status"] == "active"
    assert resumed["step"] == "reveal"


def test_restart_abandons_the_unfinished_session(client, clip_id, session: Session) -> None:
    first = start(client, clip_id)
    client.patch(f"/api/sessions/{first['id']}", json={"step": "dictate"})
    client.put(
        f"/api/sessions/{first['id']}/flags",
        json={"sentence_id": sentence_ids(client, clip_id)[0]},
    )

    again = client.post(f"/api/clips/{clip_id}/session/restart").json()

    # (SQLite may hand the new session the old one's id, so compare contents.)
    assert again["step"] == "gist"
    assert again["flagged_sentence_ids"] == []
    assert len(session.exec(select(CycleSession)).all()) == 1


def test_flags_are_kept_in_transcript_order_and_are_idempotent(client, clip_id) -> None:
    cycle = start(client, clip_id)
    first, second, third = sentence_ids(client, clip_id)
    url = f"/api/sessions/{cycle['id']}/flags"

    client.put(url, json={"sentence_id": third})
    client.put(url, json={"sentence_id": first})
    body = client.put(url, json={"sentence_id": third, "source": "manual"}).json()
    assert body["flagged_sentence_ids"] == [first, third]

    body = client.delete(f"{url}/{first}").json()
    assert body["flagged_sentence_ids"] == [third]
    assert client.delete(f"{url}/{second}").status_code == 200, "unflagging twice is fine"


def test_a_sentence_from_another_clip_cannot_be_flagged(client, clip_id) -> None:
    cycle = start(client, clip_id)
    response = client.put(f"/api/sessions/{cycle['id']}/flags", json={"sentence_id": 999})
    assert response.status_code == 404


def test_active_time_adds_up_and_is_logged_as_intensive_listening(
    client, clip_id, session: Session
) -> None:
    cycle = start(client, clip_id)
    url = f"/api/sessions/{cycle['id']}"

    client.patch(url, json={"add_active_seconds": 30})
    body = client.patch(url, json={"add_active_seconds": 45}).json()
    assert body["active_seconds"] == 75

    logs = session.exec(select(ListeningLog)).all()
    assert len(logs) == 1, "one row per day and clip"
    assert logs[0].kind == "intensive"
    assert logs[0].clip_id == clip_id
    assert logs[0].minutes == pytest.approx(1.25)


def test_one_report_of_activity_is_capped(client, clip_id) -> None:
    cycle = start(client, clip_id)
    body = client.patch(f"/api/sessions/{cycle['id']}", json={"add_active_seconds": 36000}).json()
    assert body["active_seconds"] == 300


def test_dictations_in_a_session_are_reported_on_it(client, clip_id) -> None:
    cycle = start(client, clip_id)
    first, second, _third = sentence_ids(client, clip_id)

    def dictate(sentence_id: int, answer: str) -> None:
        client.post(
            "/api/dictation/check",
            json={
                "sentence_id": sentence_id,
                "answer": answer,
                "context": "cycle",
                "session_id": cycle["id"],
                "duration_s": 20,
            },
        )

    dictate(first, "moi")  # 50%
    dictate(first, "moi vaan")  # 100%: the later attempt replaces the first
    dictate(second, "mä oon menossa")  # 75%

    body = client.get(f"/api/sessions/{cycle['id']}").json()
    assert body["dictated_sentence_ids"] == [first, second]
    assert body["dictation_accuracy"] == pytest.approx(0.875)


def test_cycle_dictation_time_is_not_counted_twice(client, clip_id, session: Session) -> None:
    cycle = start(client, clip_id)
    first = sentence_ids(client, clip_id)[0]
    client.post(
        "/api/dictation/check",
        json={"sentence_id": first, "answer": "moi vaan", "context": "cycle",
              "session_id": cycle["id"], "duration_s": 60},
    )  # fmt: skip
    assert session.exec(select(ListeningLog)).all() == []

    client.post(
        "/api/dictation/check",
        json={"sentence_id": first, "answer": "moi vaan", "context": "practice", "duration_s": 60},
    )
    logs = session.exec(select(ListeningLog)).all()
    assert [log.minutes for log in logs] == [1.0], "free practice does count"


def test_completing_a_session(client, clip_id) -> None:
    cycle = start(client, clip_id)
    body = client.post(
        f"/api/sessions/{cycle['id']}/complete", json={"comprehension_rating": 4}
    ).json()

    assert body["status"] == "completed"
    assert body["comprehension_rating"] == 4
    assert body["completed_at"] is not None
    assert client.get(f"/api/clips/{clip_id}").json()["study_status"] == "completed"
    assert client.get(f"/api/clips/{clip_id}/session").json() is None
    assert client.patch(f"/api/sessions/{cycle['id']}", json={"step": "gist"}).status_code == 409

    fresh = start(client, clip_id)
    assert fresh["id"] != cycle["id"], "a finished clip can be worked through again"


@pytest.mark.parametrize("rating", [0, 6])
def test_rating_must_be_one_to_five(client, clip_id, rating: int) -> None:
    cycle = start(client, clip_id)
    response = client.post(
        f"/api/sessions/{cycle['id']}/complete", json={"comprehension_rating": rating}
    )
    assert response.status_code == 422


def test_a_clip_that_is_still_importing_cannot_start_a_cycle(
    client, clip_id, session: Session
) -> None:
    clip = session.get(Clip, clip_id)
    clip.status = "importing"
    session.add(clip)
    session.commit()
    assert client.post(f"/api/clips/{clip_id}/session").status_code == 409


# --- Working on part of a clip -------------------------------------------------


def test_a_session_can_cover_part_of_the_clip(client, clip_id) -> None:
    body = client.post(f"/api/clips/{clip_id}/session", json={"start_s": 3.0, "end_s": 8.0}).json()
    assert (body["start_s"], body["end_s"]) == (3.0, 8.0)

    resumed = client.post(f"/api/clips/{clip_id}/session", json={"start_s": 0, "end_s": 5}).json()
    assert resumed["id"] == body["id"]
    assert (resumed["start_s"], resumed["end_s"]) == (3.0, 8.0), "a resumed session keeps its part"


def test_without_a_range_the_session_covers_the_whole_clip(client, clip_id) -> None:
    body = start(client, clip_id)
    assert (body["start_s"], body["end_s"]) == (None, None)


def test_a_range_that_is_the_whole_clip_is_stored_as_the_whole_clip(client, clip_id) -> None:
    body = client.post(f"/api/clips/{clip_id}/session", json={"start_s": 0, "end_s": 99}).json()
    assert (body["start_s"], body["end_s"]) == (None, None)


def test_the_range_is_kept_inside_the_clip(client, clip_id) -> None:
    body = client.post(f"/api/clips/{clip_id}/session", json={"start_s": 2, "end_s": 99}).json()
    assert (body["start_s"], body["end_s"]) == (2.0, 9.0)


@pytest.mark.parametrize("excerpt", [{"start_s": 4, "end_s": 6}, {"start_s": 8, "end_s": 3}])
def test_an_excerpt_must_be_at_least_five_seconds(client, clip_id, excerpt: dict) -> None:
    response = client.post(f"/api/clips/{clip_id}/session", json=excerpt)
    assert response.status_code == 422
    assert "at least 5 seconds" in response.json()["detail"]


def test_restart_can_choose_a_different_part(client, clip_id) -> None:
    client.post(f"/api/clips/{clip_id}/session", json={"start_s": 0, "end_s": 5})
    again = client.post(
        f"/api/clips/{clip_id}/session/restart", json={"start_s": 3, "end_s": 9}
    ).json()
    assert (again["start_s"], again["end_s"]) == (3.0, 9.0)
    assert again["step"] == "gist"


def test_the_next_excerpt_is_suggested_to_start_where_the_last_one_ended(
    client, clip_id, session: Session
) -> None:
    # Make the clip long enough to have a "rest" after the first excerpt.
    clip = session.get(Clip, clip_id)
    clip.duration_s = 60
    session.add(clip)
    session.commit()
    url = f"/api/clips/{clip_id}/session/suggested-start"
    assert client.get(url).json() == {"start_s": 0.0}

    first = client.post(f"/api/clips/{clip_id}/session", json={"start_s": 0, "end_s": 20}).json()
    assert client.get(url).json() == {"start_s": 0.0}, "an unfinished session does not count"
    client.post(f"/api/sessions/{first['id']}/complete", json={"comprehension_rating": 3})
    assert client.get(url).json() == {"start_s": 20.0}

    last = client.post(f"/api/clips/{clip_id}/session", json={"start_s": 20, "end_s": 60}).json()
    client.post(f"/api/sessions/{last['id']}/complete", json={"comprehension_rating": 4})
    assert client.get(url).json() == {"start_s": 0.0}, "after reaching the end, start over"


def test_finishing_an_excerpt_does_not_complete_the_clip_unless_it_reaches_the_end(
    client, clip_id, session: Session
) -> None:
    clip = session.get(Clip, clip_id)
    clip.duration_s = 60
    session.add(clip)
    session.commit()

    middle = client.post(f"/api/clips/{clip_id}/session", json={"start_s": 0, "end_s": 20}).json()
    client.post(f"/api/sessions/{middle['id']}/complete", json={"comprehension_rating": 3})
    assert client.get(f"/api/clips/{clip_id}").json()["study_status"] == "in_progress"

    final = client.post(f"/api/clips/{clip_id}/session", json={"start_s": 20, "end_s": 60}).json()
    client.post(f"/api/sessions/{final['id']}/complete", json={"comprehension_rating": 3})
    assert client.get(f"/api/clips/{clip_id}").json()["study_status"] == "completed"


def test_an_unfinished_session_can_be_discarded_but_a_finished_one_cannot(client, clip_id) -> None:
    cycle = start(client, clip_id)
    assert client.delete(f"/api/sessions/{cycle['id']}").status_code == 204
    assert client.get(f"/api/clips/{clip_id}/session").json() is None

    done = start(client, clip_id)
    client.post(f"/api/sessions/{done['id']}/complete", json={"comprehension_rating": 3})
    assert client.delete(f"/api/sessions/{done['id']}").status_code == 409
