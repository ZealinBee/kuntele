"""The import pipeline: download → extract audio → transcribe → segment.

Runs as a background job. Each stage reports progress so the library can show
where an import is.
"""

import json
import tempfile
from collections.abc import Callable
from io import BytesIO
from pathlib import Path

from sqlmodel import Session, delete

from app.config import Settings, get_settings
from app.finnish.segmentation import segment_sentences, words_per_minute
from app.jobs.base import JobContext, JobFailed, register_handler
from app.media import ffmpeg
from app.media.download import download_audio
from app.media.ffmpeg import MediaError
from app.models import Clip, Sentence
from app.models.base import utcnow
from app.models.enums import ClipStatus, SourceType
from app.storage import Storage, get_storage
from app.transcription import (
    TranscriptionError,
    TranscriptionProvider,
    ensure_word_timestamps,
    get_provider,
)

IMPORT_JOB = "import_clip"

# The share of the progress bar each stage gets: (start, end).
STAGES: dict[str, tuple[float, float]] = {
    "download": (0.00, 0.15),
    "extract": (0.15, 0.25),
    "transcribe": (0.25, 0.95),
    "segment": (0.95, 1.00),
}

ProviderFactory = Callable[[str, str, Settings], TranscriptionProvider]


def clip_key(clip_id: int, filename: str) -> str:
    """Storage key for one of a clip's files."""
    return f"clips/{clip_id}/{filename}"


class ClipDeleted(JobFailed):
    """The clip was deleted while its import was running."""


def _stage_progress(stage: str, fraction: float = 0.0) -> float:
    start, end = STAGES[stage]
    return start + (end - start) * max(0.0, min(fraction, 1.0))


def _require_clip(session: Session, clip_id: int) -> Clip:
    clip = session.get(Clip, clip_id)
    if clip is None:
        raise ClipDeleted("The clip was deleted.")
    return clip


def run_import(
    context: JobContext,
    settings: Settings,
    storage: Storage,
    provider_factory: ProviderFactory = get_provider,
) -> None:
    job = context.load_job()
    payload = job.payload
    clip_id = job.clip_id
    if clip_id is None:
        raise JobFailed("This import job is not attached to a clip.")

    try:
        with tempfile.TemporaryDirectory(prefix="kuuntele-import-") as work:
            work_dir = Path(work)
            source = _fetch_source(context, storage, payload, clip_id, work_dir)
            duration = _extract_audio(context, storage, clip_id, source, work_dir)
            result = _transcribe(context, settings, payload, work_dir, provider_factory)
            _save_transcript(context, clip_id, duration, result)
    except (MediaError, TranscriptionError) as error:
        raise JobFailed(str(error)) from error

    # The original upload is no longer needed once the import has succeeded.
    if payload.get("source_key"):
        storage.delete(payload["source_key"])


def _fetch_source(
    context: JobContext, storage: Storage, payload: dict, clip_id: int, work_dir: Path
) -> Path:
    """Get the original media onto local disk, downloading it if it is a link."""
    if payload["source"] == SourceType.UPLOAD:
        source = work_dir / f"source{Path(payload['source_key']).suffix}"
        with storage.open(payload["source_key"]) as stored, source.open("wb") as target:
            target.write(stored.read())
        return source

    context.progress("download", _stage_progress("download"), "Connecting")
    download = download_audio(
        payload["url"],
        work_dir,
        lambda fraction: context.progress_throttled(
            "download", _stage_progress("download", fraction), "Downloading"
        ),
    )
    with context.session() as session:
        clip = _require_clip(session, clip_id)
        # Use the page's title unless I typed one myself.
        if download.title and not payload.get("title_given"):
            clip.title = download.title
            session.add(clip)
            session.commit()
    return download.path


def _extract_audio(
    context: JobContext, storage: Storage, clip_id: int, source: Path, work_dir: Path
) -> float:
    """Create the playback file, the waveform outline and the WAV for transcription."""
    context.progress("extract", _stage_progress("extract"), "Reading the audio")
    duration = ffmpeg.probe_duration(source)

    playback = work_dir / "audio.m4a"
    ffmpeg.make_playback_audio(source, playback)
    storage.save_file(clip_key(clip_id, "audio.m4a"), playback)
    context.progress("extract", _stage_progress("extract", 0.6), "Drawing the waveform")

    peaks = ffmpeg.compute_peaks(playback)
    storage.save(clip_key(clip_id, "peaks.json"), BytesIO(json.dumps(peaks).encode()))

    ffmpeg.make_transcription_wav(source, work_dir / "speech.wav")

    with context.session() as session:
        clip = _require_clip(session, clip_id)
        clip.duration_s = duration
        clip.audio_key = clip_key(clip_id, "audio.m4a")
        clip.peaks_key = clip_key(clip_id, "peaks.json")
        session.add(clip)
        session.commit()
    return duration


def _transcribe(
    context: JobContext,
    settings: Settings,
    payload: dict,
    work_dir: Path,
    provider_factory: ProviderFactory,
):
    provider = provider_factory(payload["provider"], payload["model"], settings)
    context.progress(
        "transcribe",
        _stage_progress("transcribe"),
        "Transcribing (the first run also downloads the model)",
    )
    result = provider.transcribe(
        work_dir / "speech.wav",
        payload.get("language", "fi"),
        lambda fraction: context.progress_throttled(
            "transcribe", _stage_progress("transcribe", fraction), "Transcribing"
        ),
    )
    return ensure_word_timestamps(result)


def _save_transcript(context: JobContext, clip_id: int, duration: float, result) -> None:
    context.progress("segment", _stage_progress("segment"), "Splitting into sentences")
    sentences = segment_sentences(result.words)
    if not sentences:
        raise JobFailed("No speech was found in this audio.")

    with context.session() as session:
        clip = _require_clip(session, clip_id)
        # A retry replaces whatever an earlier attempt left behind.
        session.exec(delete(Sentence).where(Sentence.clip_id == clip_id))
        for position, sentence in enumerate(sentences):
            session.add(
                Sentence(
                    user_id=clip.user_id,
                    clip_id=clip_id,
                    position=position,
                    # Never let a sentence run past the end of the audio.
                    start_s=round(min(sentence.start, duration), 3),
                    end_s=round(min(sentence.end, duration), 3),
                    text=sentence.text,
                    original_text=sentence.text,
                    words=[
                        {
                            "text": word.text,
                            "start": round(word.start, 3),
                            "end": round(word.end, 3),
                            "prob": None if word.prob is None else round(word.prob, 3),
                        }
                        for word in sentence.words
                    ],
                )
            )
        clip.words_per_minute = words_per_minute(sentences)
        clip.transcription_provider = result.provider
        clip.transcription_model = result.model
        clip.status = ClipStatus.READY
        clip.updated_at = utcnow()
        session.add(clip)
        session.commit()


def _handle_import_job(context: JobContext) -> None:
    run_import(context, get_settings(), get_storage())


register_handler(IMPORT_JOB, _handle_import_job)
