"""The listening log, the dashboard figures and the Anki export."""

import csv
import io
import zipfile
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.config import Settings
from app.deps import ensure_default_user
from app.media import ffmpeg
from app.models import Clip, DictationAttempt, ListeningLog, Sentence
from app.models.base import utcnow
from app.services.stats import streak_days, week_start
from app.storage import get_storage
from app.storage.local import LocalStorage

TODAY = date.today()


def days_ago(count: int) -> date:
    return TODAY - timedelta(days=count)


@pytest.fixture
def sentence_ids(session: Session, settings: Settings) -> list[int]:
    """A ready clip (150 wpm) with two sentences."""
    user = ensure_default_user(session, settings)
    clip = Clip(
        user_id=user.id, title="Arki", source_type="upload", status="ready",
        duration_s=9, words_per_minute=150, audio_key="clips/1/audio.m4a",
    )  # fmt: skip
    session.add(clip)
    session.flush()
    ids = []
    for position, text in enumerate(["Mä oon menossa kauppaan.", "Nähdään huomenna!"]):
        words = []
        for index, token in enumerate(text.split()):
            start = position * 3 + index * 0.4
            words.append({"text": token, "start": start, "end": start + 0.3})
        sentence = Sentence(
            user_id=user.id, clip_id=clip.id, position=position,
            start_s=position * 3.0, end_s=position * 3.0 + 2.0,
            text=text, original_text=text, words=words,
        )  # fmt: skip
        session.add(sentence)
        session.flush()
        ids.append(sentence.id)
    session.commit()
    return ids


def dictate(client: TestClient, sentence_id: int, answer: str, **extra) -> dict:
    return client.post(
        "/api/dictation/check", json={"sentence_id": sentence_id, "answer": answer, **extra}
    ).json()


def backdate_attempt(session: Session, attempt_id: int, days: int) -> None:
    attempt = session.get(DictationAttempt, attempt_id)
    attempt.created_at = utcnow() - timedelta(days=days)
    session.add(attempt)
    session.commit()


def log(client: TestClient, minutes: float, days: int = 0, source: str = "Yle Areena") -> dict:
    response = client.post(
        "/api/listening",
        json={"source": source, "minutes": minutes, "logged_on": days_ago(days).isoformat()},
    )
    assert response.status_code == 201, response.text
    return response.json()


# --- Listening log -----------------------------------------------------------


def test_log_list_and_delete_extensive_listening(client) -> None:
    entry = log(client, 45, source="  Suomeksi-podcast ")
    assert entry["kind"] == "extensive"
    assert entry["source"] == "Suomeksi-podcast"
    assert entry["logged_on"] == TODAY.isoformat()

    log(client, 20, days=2)
    assert [item["minutes"] for item in client.get("/api/listening").json()] == [45, 20]

    assert client.delete(f"/api/listening/{entry['id']}").status_code == 204
    assert len(client.get("/api/listening").json()) == 1
    assert client.delete(f"/api/listening/{entry['id']}").status_code == 404


def test_the_log_lists_only_the_requested_days(client) -> None:
    log(client, 10, days=0)
    log(client, 10, days=40)
    assert len(client.get("/api/listening").json()) == 1
    assert len(client.get("/api/listening", params={"days": 60}).json()) == 2


@pytest.mark.parametrize(
    "entry",
    [
        {"source": "Yle", "minutes": 0},
        {"source": "Yle", "minutes": -5},
        {"source": "", "minutes": 10},
        {"source": "Yle", "minutes": 10, "logged_on": (TODAY + timedelta(days=1)).isoformat()},
    ],
)
def test_invalid_entries_are_refused(client, entry: dict) -> None:
    assert client.post("/api/listening", json=entry).status_code == 422


def test_intensive_time_shows_in_the_log_with_its_clip(client, sentence_ids) -> None:
    dictate(client, sentence_ids[0], "mä oon menossa kauppaan", duration_s=120)
    entries = client.get("/api/listening").json()
    assert len(entries) == 1
    assert entries[0]["kind"] == "intensive"
    assert entries[0]["minutes"] == 2
    assert entries[0]["clip_title"] == "Arki"


# --- Dashboard ---------------------------------------------------------------


def test_an_empty_dashboard_has_zeros_and_no_ratio(client) -> None:
    body = client.get("/api/dashboard").json()
    assert body["today"] == {
        "due_reviews": 0, "extensive_minutes": 0, "intensive_minutes": 0, "streak_days": 0,
    }  # fmt: skip
    assert body["total"] == {"extensive_minutes": 0, "intensive_minutes": 0}
    assert body["accuracy"] == []
    assert body["focus"] == []
    assert body["wpm_accuracy"] == []
    assert body["ratio"]["extensive_pct"] is None
    assert body["ratio"]["target_pct"] == 65
    assert len(body["listening"]) == 30
    assert len(body["errors_by_week"]) == 8


def test_today_and_the_extensive_intensive_ratio(client, sentence_ids) -> None:
    log(client, 60)
    log(client, 30, days=3)
    log(client, 500, days=20)  # outside the two-week window
    dictate(client, sentence_ids[0], "mä oon menossa kauppaan", duration_s=600)  # 5 min cap

    body = client.get("/api/dashboard").json()
    assert body["today"]["extensive_minutes"] == 60
    assert body["today"]["intensive_minutes"] == 5
    assert body["ratio"]["extensive_minutes"] == 90
    assert body["ratio"]["intensive_minutes"] == 5
    assert body["ratio"]["extensive_pct"] == 95
    # The total counts everything ever logged, including the entry from 20 days ago.
    assert body["total"] == {"extensive_minutes": 590, "intensive_minutes": 5}
    assert body["listening"][-1] == {
        "date": TODAY.isoformat(), "extensive": 60, "intensive": 5,
    }  # fmt: skip


def test_the_target_follows_settings(client) -> None:
    client.patch("/api/settings", json={"extensive_target_pct": 70})
    assert client.get("/api/dashboard").json()["ratio"]["target_pct"] == 70


def test_accuracy_is_averaged_per_day(client, sentence_ids, session: Session) -> None:
    first, second = sentence_ids
    old = dictate(client, first, "mä oon")  # 50%, moved to three days ago
    backdate_attempt(session, old["id"], days=3)
    dictate(client, first, "mä oon menossa kauppaan")  # 100% today
    dictate(client, second, "nähdään")  # 50% today

    points = client.get("/api/dashboard").json()["accuracy"]
    assert points == [
        {"date": days_ago(3).isoformat(), "accuracy": 0.5, "attempts": 1},
        {"date": TODAY.isoformat(), "accuracy": 0.75, "attempts": 2},
    ]


def test_discarded_attempts_are_left_out_of_every_figure(client, sentence_ids) -> None:
    attempt = dictate(client, sentence_ids[0], "mä oon menosa kaupan")
    client.post(f"/api/dictation/attempts/{attempt['id']}/discard")

    body = client.get("/api/dashboard").json()
    assert body["accuracy"] == []
    assert body["focus"] == []
    assert body["wpm_accuracy"] == []


def test_errors_are_counted_per_week_and_the_focus_is_the_top_two(
    client, sentence_ids, session: Session
) -> None:
    first, _second = sentence_ids
    # Today: two consonant-length slips, one wrong ending, across two attempts.
    dictate(client, first, "mä oon menosa kaupassa")
    dictate(client, first, "mä oon menosa kauppaan")
    # Three weeks ago: a missing word.
    old = dictate(client, first, "mä oon menossa")
    backdate_attempt(session, old["id"], days=21)

    body = client.get("/api/dashboard").json()
    weeks = {week["week_start"]: week for week in body["errors_by_week"]}
    this_week = weeks[week_start(TODAY).isoformat()]
    assert (this_week["consonant_length"], this_week["wrong_ending"]) == (2, 1)
    assert this_week["missing_word"] == 0
    assert weeks[week_start(days_ago(21)).isoformat()]["missing_word"] == 1

    assert body["focus"] == [
        {"category": "consonant_length", "count": 2},
        {"category": "wrong_ending", "count": 1},
    ], "only the last seven days, the commonest first"


def test_speech_rate_against_accuracy_per_clip(client, sentence_ids) -> None:
    dictate(client, sentence_ids[0], "mä oon menossa kauppaan")
    dictate(client, sentence_ids[1], "nähdään")
    points = client.get("/api/dashboard").json()["wpm_accuracy"]
    assert points == [
        {"clip_id": 1, "title": "Arki", "words_per_minute": 150, "accuracy": 0.75, "attempts": 2}
    ]


def test_due_reviews_are_counted(client, sentence_ids, session: Session) -> None:
    from app.models import ReviewCard

    dictate(client, sentence_ids[0], "mä")
    assert client.get("/api/dashboard").json()["today"]["due_reviews"] == 0
    card = session.exec(select(ReviewCard)).one()
    card.due = utcnow() - timedelta(minutes=1)
    session.add(card)
    session.commit()
    assert client.get("/api/dashboard").json()["today"]["due_reviews"] == 1


def test_streak_counts_consecutive_days_of_practice() -> None:
    today = date(2026, 11, 26)

    def day(offset: int) -> date:
        return today - timedelta(days=offset)

    assert streak_days(set(), today) == 0
    assert streak_days({day(0)}, today) == 1
    assert streak_days({day(0), day(1), day(2)}, today) == 3
    # Not practised yet today: yesterday's streak still stands.
    assert streak_days({day(1), day(2)}, today) == 2
    # A gap breaks it.
    assert streak_days({day(0), day(2), day(3)}, today) == 1
    assert streak_days({day(2), day(3)}, today) == 0


def test_streak_on_the_dashboard_uses_logs_and_attempts(
    client, sentence_ids, session: Session
) -> None:
    log(client, 15, days=2)
    old = dictate(client, sentence_ids[0], "mä oon menossa kauppaan")
    backdate_attempt(session, old["id"], days=1)
    # The dictation above also logged intensive time for today; remove that
    # so that today is "not practised yet" and the streak rests on two earlier days.
    for row in session.exec(select(ListeningLog).where(ListeningLog.kind == "intensive")).all():
        session.delete(row)
    session.commit()

    assert client.get("/api/dashboard").json()["today"]["streak_days"] == 2


def test_week_start_is_monday() -> None:
    assert week_start(date(2026, 11, 26)) == date(2026, 11, 23)
    assert week_start(date(2026, 11, 23)) == date(2026, 11, 23)
    assert week_start(date(2026, 11, 29)) == date(2026, 11, 23)


def test_backdating_helper_moves_the_local_day(session: Session, sentence_ids, client) -> None:
    attempt = dictate(client, sentence_ids[0], "mä oon")
    backdate_attempt(session, attempt["id"], days=5)
    session.expire_all()
    moved = session.get(DictationAttempt, attempt["id"])
    assert isinstance(moved.created_at, datetime)
    assert moved.created_at.astimezone().date() == days_ago(5)


# --- Anki export -------------------------------------------------------------


@pytest.fixture
def export_client(client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """The API with real local storage and a stand-in for ffmpeg's snippet cutter."""
    storage = LocalStorage(tmp_path / "media")
    storage.save("clips/1/audio.m4a", io.BytesIO(b"audio"))
    client.app.dependency_overrides[get_storage] = lambda: storage
    cuts: list[tuple[str, float, float]] = []

    def fake_cut(source: Path, target: Path, start: float, end: float) -> None:
        cuts.append((target.name, start, end))
        target.write_bytes(b"mp3")

    monkeypatch.setattr(ffmpeg, "cut_snippet", fake_cut)
    return client, cuts


def read_csv(bundle: zipfile.ZipFile, name: str) -> tuple[list[str], list[list[str]]]:
    lines = bundle.read(name).decode().splitlines()
    header = [line for line in lines if line.startswith("#")]
    rows = list(csv.reader([line for line in lines if not line.startswith("#")]))
    return header, rows


def test_anki_export_has_csv_files_and_audio_snippets(export_client, sentence_ids) -> None:
    client, cuts = export_client
    first, second = sentence_ids
    client.post(
        "/api/vocab",
        json={"sentence_id": first, "word_index": 3, "lemma": "kauppa", "gloss": "shop, store"},
    )
    dictate(client, second, "nähdään")  # fails, so the sentence goes into review

    response = client.get("/api/export/anki")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/zip"
    bundle = zipfile.ZipFile(io.BytesIO(response.content))

    assert sorted(bundle.namelist()) == [
        "README.txt",
        "media/kuuntele-s2.mp3",
        "media/kuuntele-v1.mp3",
        "sentences.csv",
        "vocabulary.csv",
    ]

    header, words = read_csv(bundle, "vocabulary.csv")
    assert "#columns:Word,Seen as,Meaning,Sentence,Audio,Source" in header
    assert words == [
        [
            "kauppa",
            "kauppaan",
            "shop, store",
            "Mä oon menossa kauppaan.",
            "[sound:kuuntele-v1.mp3]",
            "Arki",
        ]
    ]

    header, sentences = read_csv(bundle, "sentences.csv")
    assert "#columns:Audio,Sentence,Source" in header
    assert sentences == [["[sound:kuuntele-s2.mp3]", "Nähdään huomenna!", "Arki"]]

    assert ("kuuntele-s2.mp3", 3.0, 5.0) in cuts
    assert ("kuuntele-v1.mp3", 0.0, 2.0) in cuts


def test_an_empty_export_still_downloads(export_client) -> None:
    client, _cuts = export_client
    bundle = zipfile.ZipFile(io.BytesIO(client.get("/api/export/anki").content))
    assert sorted(bundle.namelist()) == ["README.txt", "sentences.csv", "vocabulary.csv"]
    _header, rows = read_csv(bundle, "vocabulary.csv")
    assert rows == []


def test_export_leaves_the_audio_field_empty_when_a_snippet_cannot_be_cut(
    export_client, sentence_ids, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, _cuts = export_client

    def broken(source: Path, target: Path, start: float, end: float) -> None:
        raise ffmpeg.MediaError("ffmpeg is not installed.")

    monkeypatch.setattr(ffmpeg, "cut_snippet", broken)
    client.post("/api/vocab", json={"sentence_id": sentence_ids[0], "word_index": 3})

    bundle = zipfile.ZipFile(io.BytesIO(client.get("/api/export/anki").content))
    _header, rows = read_csv(bundle, "vocabulary.csv")
    assert rows[0][4] == ""
    assert [name for name in bundle.namelist() if name.startswith("media/")] == []
