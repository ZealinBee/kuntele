"""The import pipeline end to end, with ffmpeg and Whisper replaced by fakes."""

import io
import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlmodel import Session, select

from app.config import Settings
from app.jobs import get_job_queue
from app.jobs.base import register_handler
from app.jobs.inprocess import InProcessJobQueue
from app.media import ffmpeg
from app.media.download import Download
from app.media.ffmpeg import MediaError
from app.models import Clip, Job, Sentence
from app.services import importer
from app.storage import get_storage
from app.storage.local import LocalStorage
from app.transcription.base import Segment, TranscriptionError, TranscriptionResult, Word


class FakeProvider:
    """Returns a fixed two-sentence transcript."""

    name = "fake"
    model = "fake-1"

    def transcribe(self, audio_path: Path, language: str, on_progress) -> TranscriptionResult:
        on_progress(0.5)
        on_progress(1.0)
        words = [
            Word("Moi,", 0.0, 0.4, 0.99),
            Word("mitä", 0.5, 0.8, 0.98),
            Word("kuuluu?", 0.8, 1.3, 0.97),
            Word("Ihan", 2.0, 2.3, 0.95),
            Word("hyvää.", 2.3, 2.9, 0.96),
        ]
        return TranscriptionResult(
            segments=[Segment("Moi, mitä kuuluu? Ihan hyvää.", 0.0, 2.9, words)],
            provider=self.name,
            model=self.model,
        )


class FailingProvider(FakeProvider):
    def transcribe(self, audio_path: Path, language: str, on_progress) -> TranscriptionResult:
        raise TranscriptionError("The model ran out of memory.")


class RecordingQueue:
    """Stands in for the job queue: remembers jobs instead of running them."""

    def __init__(self) -> None:
        self.job_ids: list[int] = []

    def enqueue(self, job_id: int) -> None:
        self.job_ids.append(job_id)


@pytest.fixture
def storage(tmp_path: Path) -> LocalStorage:
    return LocalStorage(tmp_path / "media")


@pytest.fixture
def queue() -> RecordingQueue:
    return RecordingQueue()


@pytest.fixture
def fake_ffmpeg(monkeypatch: pytest.MonkeyPatch) -> None:
    """Replace every ffmpeg call the importer makes with a trivial stand-in."""
    monkeypatch.setattr(ffmpeg, "probe_duration", lambda path: 3.0)
    monkeypatch.setattr(
        ffmpeg, "make_playback_audio", lambda source, target: target.write_bytes(b"m4a")
    )
    monkeypatch.setattr(
        ffmpeg, "make_transcription_wav", lambda source, target: target.write_bytes(b"wav")
    )
    monkeypatch.setattr(ffmpeg, "compute_peaks", lambda path: [0.1, 0.5, 0.2])


@pytest.fixture
def api(
    client: TestClient, storage: LocalStorage, queue: RecordingQueue, fake_ffmpeg: None
) -> TestClient:
    client.app.dependency_overrides[get_storage] = lambda: storage
    client.app.dependency_overrides[get_job_queue] = lambda: queue
    return client


@pytest.fixture
def run_jobs(
    engine: Engine, settings: Settings, storage: LocalStorage, queue: RecordingQueue
) -> Iterator:
    """Returns a function that runs every queued job with the given provider."""

    def run(provider_class: type = FakeProvider) -> None:
        register_handler(
            importer.IMPORT_JOB,
            lambda context: importer.run_import(
                context, settings, storage, lambda name, model, _settings: provider_class()
            ),
        )
        worker = InProcessJobQueue(engine)
        while queue.job_ids:
            worker.run_job(queue.job_ids.pop(0))

    yield run
    register_handler(importer.IMPORT_JOB, importer._handle_import_job)


def upload(api: TestClient, filename: str = "uutiset.mp3", **form: str):
    return api.post(
        "/api/clips/upload",
        files={"file": (filename, io.BytesIO(b"fake audio bytes"), "audio/mpeg")},
        data=form,
    )


def test_upload_creates_an_importing_clip_and_queues_a_job(api, queue) -> None:
    response = upload(api, tags=json.dumps(["Uutiset", " yle "]))

    assert response.status_code == 201
    clip = response.json()
    assert clip["title"] == "uutiset"
    assert clip["status"] == "importing"
    assert clip["tags"] == ["uutiset", "yle"]
    assert clip["job"]["status"] == "queued"
    assert clip["job"]["stages"] == ["extract", "transcribe", "segment"]
    assert len(queue.job_ids) == 1


def test_upload_rejects_files_that_are_not_media(api) -> None:
    response = upload(api, filename="notes.pdf")
    assert response.status_code == 415


def test_successful_import_produces_sentences_and_metadata(api, run_jobs, storage) -> None:
    clip_id = upload(api).json()["id"]
    run_jobs()

    clip = api.get(f"/api/clips/{clip_id}").json()
    assert clip["status"] == "ready"
    assert clip["job"] is None
    assert clip["duration_s"] == 3.0
    assert clip["transcription_provider"] == "fake"
    assert clip["sentence_count"] == 2
    assert [sentence["text"] for sentence in clip["sentences"]] == [
        "Moi, mitä kuuluu?",
        "Ihan hyvää.",
    ]
    first = clip["sentences"][0]
    assert (first["start_s"], first["end_s"]) == (0.0, 1.3)
    assert first["words"][2] == {"text": "kuuluu?", "start": 0.8, "end": 1.3, "prob": 0.97}
    # 5 words over 2.2 seconds of speech.
    assert clip["words_per_minute"] == pytest.approx(5 / (2.2 / 60), abs=0.1)

    assert storage.exists(f"clips/{clip_id}/audio.m4a")
    assert not storage.exists(f"clips/{clip_id}/source.mp3"), "the original is removed"
    assert api.get(f"/api/clips/{clip_id}/peaks").json() == [0.1, 0.5, 0.2]
    assert api.get(f"/api/clips/{clip_id}/audio").content == b"m4a"


def test_failed_import_shows_the_reason_and_can_be_retried(api, run_jobs, storage) -> None:
    clip_id = upload(api).json()["id"]
    run_jobs(FailingProvider)

    clip = api.get(f"/api/clips/{clip_id}").json()
    assert clip["status"] == "failed"
    assert clip["job"]["status"] == "failed"
    assert clip["job"]["error"] == "The model ran out of memory."
    assert storage.exists(f"clips/{clip_id}/source.mp3"), "the original is kept for a retry"

    retried = api.post(f"/api/clips/{clip_id}/retry")
    assert retried.status_code == 200
    assert retried.json()["status"] == "importing"
    run_jobs()
    assert api.get(f"/api/clips/{clip_id}").json()["status"] == "ready"


def test_a_file_without_audio_fails_with_a_clear_message(api, run_jobs, monkeypatch) -> None:
    def no_audio(path: Path) -> float:
        raise MediaError("This file has no audio track.")

    monkeypatch.setattr(ffmpeg, "probe_duration", no_audio)
    clip_id = upload(api, filename="silent.mp4").json()["id"]
    run_jobs()

    assert (
        api.get(f"/api/clips/{clip_id}").json()["job"]["error"] == "This file has no audio track."
    )


def test_retry_is_refused_unless_the_import_failed(api, run_jobs) -> None:
    clip_id = upload(api).json()["id"]
    run_jobs()
    assert api.post(f"/api/clips/{clip_id}/retry").status_code == 409


def test_url_import_downloads_then_uses_the_page_title(api, run_jobs, queue, monkeypatch) -> None:
    def fake_download(url: str, target_dir: Path, on_progress):
        on_progress(1.0)
        path = target_dir / "download.m4a"
        path.write_bytes(b"downloaded")
        return Download(path=path, title="Ykkösaamu")

    monkeypatch.setattr(importer, "download_audio", fake_download)
    response = api.post("/api/clips/import-url", json={"url": "https://areena.yle.fi/1-234"})

    assert response.status_code == 201
    clip = response.json()
    assert clip["title"] == "https://areena.yle.fi/1-234"
    assert clip["job"]["stages"] == ["download", "extract", "transcribe", "segment"]

    run_jobs()
    clip = api.get(f"/api/clips/{clip['id']}").json()
    assert clip["status"] == "ready"
    assert clip["title"] == "Ykkösaamu"


def test_url_import_keeps_a_title_i_typed(api, run_jobs, monkeypatch) -> None:
    def fake_download(url: str, target_dir: Path, on_progress):
        path = target_dir / "download.m4a"
        path.write_bytes(b"downloaded")
        return Download(path=path, title="Page title")

    monkeypatch.setattr(importer, "download_audio", fake_download)
    clip = api.post(
        "/api/clips/import-url", json={"url": "https://example.com/v", "title": "Oma nimi"}
    ).json()
    run_jobs()
    assert api.get(f"/api/clips/{clip['id']}").json()["title"] == "Oma nimi"


def test_geo_blocked_download_fails_with_an_explanation(api, run_jobs, monkeypatch) -> None:
    def blocked(url: str, target_dir: Path, on_progress):
        raise MediaError("This programme is geo-blocked.")

    monkeypatch.setattr(importer, "download_audio", blocked)
    clip = api.post("/api/clips/import-url", json={"url": "https://areena.yle.fi/1-9"}).json()
    run_jobs()

    clip = api.get(f"/api/clips/{clip['id']}").json()
    assert clip["status"] == "failed"
    assert "geo-blocked" in clip["job"]["error"]


@pytest.mark.parametrize("url", ["not a link", "ftp://example.com/a.mp3", "file:///etc/passwd"])
def test_url_import_rejects_things_that_are_not_web_links(api, url: str) -> None:
    assert api.post("/api/clips/import-url", json={"url": url}).status_code == 422


def test_list_search_and_filters(api, run_jobs) -> None:
    news = upload(api, filename="a.mp3", title="Yle Uutiset selkosuomeksi").json()["id"]
    podcast = upload(api, filename="b.mp3", title="Podcast: arki", tags='["podcast"]').json()["id"]
    run_jobs()
    api.patch(f"/api/clips/{news}", json={"difficulty": 2, "study_status": "in_progress"})

    def ids(**params) -> list[int]:
        return [clip["id"] for clip in api.get("/api/clips", params=params).json()]

    assert ids() == [podcast, news], "newest first"
    assert ids(q="uutiset") == [news]
    assert ids(q="ARKI") == [podcast]
    assert ids(tag="podcast") == [podcast]
    assert ids(difficulty=2) == [news]
    assert ids(study_status="in_progress") == [news]
    assert ids(q="nothing like this") == []
    assert api.get("/api/tags").json() == [{"name": "podcast", "count": 1}]


def test_update_clip_metadata(api, run_jobs) -> None:
    clip_id = upload(api).json()["id"]
    run_jobs()

    updated = api.patch(
        f"/api/clips/{clip_id}",
        json={"title": "  Uusi nimi ", "difficulty": 4, "tags": ["Arki", "arki", "puhekieli"]},
    ).json()
    assert updated["title"] == "Uusi nimi"
    assert updated["difficulty"] == 4
    assert updated["tags"] == ["arki", "puhekieli"]

    cleared = api.patch(f"/api/clips/{clip_id}", json={"difficulty": None}).json()
    assert cleared["difficulty"] is None
    assert cleared["title"] == "Uusi nimi"

    assert api.patch(f"/api/clips/{clip_id}", json={"difficulty": 9}).status_code == 422


def test_delete_removes_rows_and_files(api, run_jobs, storage, session: Session) -> None:
    clip_id = upload(api).json()["id"]
    run_jobs()

    assert api.delete(f"/api/clips/{clip_id}").status_code == 204

    assert api.get(f"/api/clips/{clip_id}").status_code == 404
    assert session.exec(select(Clip)).all() == []
    assert session.exec(select(Sentence)).all() == []
    assert session.exec(select(Job)).all() == []
    assert not storage.exists(f"clips/{clip_id}/audio.m4a")


def test_deleting_a_clip_before_its_import_runs_cancels_the_job(api, run_jobs, queue) -> None:
    clip_id = upload(api).json()["id"]
    api.delete(f"/api/clips/{clip_id}")
    run_jobs()  # must not raise
    assert api.get("/api/clips").json() == []


def interrupt_running_job(session: Session) -> None:
    """Leave the job as a server crash would: still marked as running."""
    session.expire_all()
    job = session.exec(select(Job)).one()
    job.status = "running"
    job.stage = "transcribe"
    job.progress = 0.6
    session.add(job)
    session.commit()


def test_an_interrupted_import_starts_again_after_a_restart(
    api, run_jobs, queue, engine: Engine, session: Session
) -> None:
    clip_id = upload(api).json()["id"]
    queue.job_ids.clear()
    interrupt_running_job(session)

    # What the server does when it starts: find the job and queue it again.
    restarted = InProcessJobQueue(engine)
    restarted._recover_unfinished_jobs()

    clip = api.get(f"/api/clips/{clip_id}").json()
    assert clip["status"] == "importing"
    assert clip["job"]["status"] == "queued"
    assert clip["job"]["progress"] == 0

    queue.job_ids.append(restarted._queue.get_nowait())
    run_jobs()
    assert api.get(f"/api/clips/{clip_id}").json()["status"] == "ready"


def test_an_import_interrupted_again_and_again_is_eventually_failed(
    api, engine: Engine, session: Session
) -> None:
    clip_id = upload(api).json()["id"]

    for _ in range(3):
        interrupt_running_job(session)
        InProcessJobQueue(engine)._recover_unfinished_jobs()
        assert api.get(f"/api/clips/{clip_id}").json()["status"] == "importing"

    interrupt_running_job(session)
    InProcessJobQueue(engine)._recover_unfinished_jobs()

    clip = api.get(f"/api/clips/{clip_id}").json()
    assert clip["status"] == "failed"
    assert "several times" in clip["job"]["error"]


def test_a_manual_retry_gets_a_fresh_allowance_of_restarts(
    api, engine: Engine, session: Session
) -> None:
    clip_id = upload(api).json()["id"]
    for _ in range(4):
        interrupt_running_job(session)
        InProcessJobQueue(engine)._recover_unfinished_jobs()

    api.post(f"/api/clips/{clip_id}/retry")

    session.expire_all()
    newest = session.exec(select(Job).order_by(Job.id.desc())).first()
    assert "restarts" not in newest.payload


def test_unknown_clip_is_404(api) -> None:
    assert api.get("/api/clips/999").status_code == 404
    assert api.delete("/api/clips/999").status_code == 404
