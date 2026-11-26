"""The library: importing, listing, editing and deleting clips."""

import json
import re
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlmodel import Session, col, delete, select

from app.config import TranscriptionProviderName
from app.deps import CurrentUser, SessionDep
from app.jobs import JobQueue, get_job_queue
from app.media.download import validate_url
from app.media.ffmpeg import MediaError
from app.models import Clip, ClipTag, Job, Sentence, Tag, User, UserSettings
from app.models.base import utcnow
from app.models.enums import ClipStatus, SourceType, StudyStatus
from app.services.importer import IMPORT_JOB, clip_key
from app.storage import Storage, get_storage

router = APIRouter(tags=["library"])

JobQueueDep = Annotated[JobQueue, Depends(get_job_queue)]
StorageDep = Annotated[Storage, Depends(get_storage)]

# Stages shown in the import progress stepper, in order.
URL_STAGES = ["download", "extract", "transcribe", "segment"]
UPLOAD_STAGES = ["extract", "transcribe", "segment"]


# --- Schemas -----------------------------------------------------------------


class JobRead(BaseModel):
    id: int
    status: str
    stage: str | None
    stages: list[str]
    progress: float
    message: str | None
    error: str | None


class ClipRead(BaseModel):
    id: int
    title: str
    source_type: str
    source_url: str | None
    original_filename: str | None
    status: str
    study_status: str
    duration_s: float | None
    words_per_minute: float | None
    difficulty: int | None
    tags: list[str]
    sentence_count: int
    transcription_provider: str | None
    transcription_model: str | None
    created_at: datetime
    # The latest import job, while the clip is importing or after it failed.
    job: JobRead | None


class SentenceRead(BaseModel):
    id: int
    position: int
    start_s: float
    end_s: float
    text: str
    words: list[dict[str, Any]]
    edited: bool


class ClipDetail(ClipRead):
    sentences: list[SentenceRead]


class ClipUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    difficulty: int | None = Field(default=None, ge=1, le=5)
    study_status: StudyStatus | None = None
    tags: list[str] | None = None


class UrlImport(BaseModel):
    url: str
    title: str | None = Field(default=None, max_length=300)
    provider: TranscriptionProviderName | None = None
    tags: list[str] = []


class TagCount(BaseModel):
    name: str
    count: int


# --- Helpers -----------------------------------------------------------------


def get_clip_or_404(session: Session, user: User, clip_id: int) -> Clip:
    clip = session.get(Clip, clip_id)
    if clip is None or clip.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Clip not found")
    return clip


def normalize_tags(tags: list[str]) -> list[str]:
    """Lowercase, trim, drop empties and duplicates, keeping the given order."""
    seen: dict[str, None] = {}
    for tag in tags:
        cleaned = re.sub(r"\s+", " ", tag).strip().lower()
        if cleaned:
            seen.setdefault(cleaned[:40])
    return list(seen)


def set_clip_tags(session: Session, clip: Clip, tags: list[str]) -> None:
    """Replace the clip's tags with `tags`, creating any that are new."""
    session.exec(delete(ClipTag).where(col(ClipTag.clip_id) == clip.id))
    for name in normalize_tags(tags):
        tag = session.exec(select(Tag).where(Tag.user_id == clip.user_id, Tag.name == name)).first()
        if tag is None:
            tag = Tag(user_id=clip.user_id, name=name)
            session.add(tag)
            session.flush()
        session.add(ClipTag(clip_id=clip.id, tag_id=tag.id))


def job_to_read(job: Job) -> JobRead:
    stages = URL_STAGES if job.payload.get("source") == SourceType.URL else UPLOAD_STAGES
    return JobRead(
        id=job.id,
        status=job.status,
        stage=job.stage,
        stages=stages,
        progress=job.progress,
        message=job.message,
        error=job.error,
    )


def clips_to_read(session: Session, clips: list[Clip]) -> list[ClipRead]:
    """Build API objects for many clips with a fixed number of queries."""
    ids = [clip.id for clip in clips]
    if not ids:
        return []

    tags_by_clip: dict[int, list[str]] = {clip_id: [] for clip_id in ids}
    tag_rows = session.exec(
        select(ClipTag.clip_id, Tag.name)
        .join(Tag, col(Tag.id) == col(ClipTag.tag_id))
        .where(col(ClipTag.clip_id).in_(ids))
        .order_by(Tag.name)
    ).all()
    for clip_id, name in tag_rows:
        tags_by_clip[clip_id].append(name)

    counts = dict(
        session.exec(
            select(Sentence.clip_id, func.count())
            .where(col(Sentence.clip_id).in_(ids))
            .group_by(Sentence.clip_id)
        ).all()
    )

    # The newest job per clip (ids only ever grow, so the highest id is the newest).
    unfinished = [clip.id for clip in clips if clip.status != ClipStatus.READY]
    latest_jobs: dict[int, Job] = {}
    if unfinished:
        jobs = session.exec(
            select(Job).where(col(Job.clip_id).in_(unfinished)).order_by(col(Job.id))
        ).all()
        latest_jobs = {job.clip_id: job for job in jobs}

    return [
        ClipRead(
            **clip.model_dump(),
            tags=tags_by_clip[clip.id],
            sentence_count=counts.get(clip.id, 0),
            job=job_to_read(latest_jobs[clip.id]) if clip.id in latest_jobs else None,
        )
        for clip in clips
    ]


def start_import(
    session: Session,
    queue: JobQueue,
    user: User,
    clip: Clip,
    payload: dict[str, Any],
    provider: str | None,
) -> None:
    """Create the import job for `clip` and hand it to the queue."""
    settings = session.get_one(UserSettings, user.id)
    job = Job(
        user_id=user.id,
        kind=IMPORT_JOB,
        clip_id=clip.id,
        payload={
            **payload,
            "provider": provider or settings.transcription_provider,
            "model": settings.whisper_model,
            "language": clip.language,
        },
    )
    session.add(job)
    session.commit()
    queue.enqueue(job.id)


# --- Import ------------------------------------------------------------------

ALLOWED_UPLOAD_SUFFIXES = {
    ".mp3", ".m4a", ".aac", ".wav", ".flac", ".ogg", ".opus", ".oga", ".wma", ".aiff",
    ".mp4", ".m4v", ".mov", ".mkv", ".webm", ".avi", ".ts", ".3gp",
}  # fmt: skip


@router.post("/clips/upload", response_model=ClipRead, status_code=status.HTTP_201_CREATED)
def upload_clip(
    user: CurrentUser,
    session: SessionDep,
    queue: JobQueueDep,
    storage: StorageDep,
    file: Annotated[UploadFile, File()],
    title: Annotated[str | None, Form(max_length=300)] = None,
    provider: Annotated[TranscriptionProviderName | None, Form()] = None,
    tags: Annotated[str, Form(description="A JSON list of tag names")] = "[]",
) -> ClipRead:
    filename = Path(file.filename or "upload").name
    suffix = Path(filename).suffix.lower()
    if suffix not in ALLOWED_UPLOAD_SUFFIXES:
        raise HTTPException(
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            f"“{suffix or filename}” is not an audio or video file Kuuntele can read.",
        )
    try:
        tag_names = [str(tag) for tag in json.loads(tags)]
    except (ValueError, TypeError) as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Invalid tags") from error

    clip = Clip(
        user_id=user.id,
        title=(title or "").strip() or Path(filename).stem,
        source_type=SourceType.UPLOAD,
        original_filename=filename,
    )
    session.add(clip)
    session.flush()
    set_clip_tags(session, clip, tag_names)
    session.commit()

    source_key = clip_key(clip.id, f"source{suffix}")
    storage.save(source_key, file.file)
    start_import(
        session,
        queue,
        user,
        clip,
        {"source": SourceType.UPLOAD, "source_key": source_key},
        provider,
    )
    return clips_to_read(session, [clip])[0]


@router.post("/clips/import-url", response_model=ClipRead, status_code=status.HTTP_201_CREATED)
def import_clip_from_url(
    request: UrlImport, user: CurrentUser, session: SessionDep, queue: JobQueueDep
) -> ClipRead:
    try:
        url = validate_url(request.url)
    except MediaError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from error

    title = (request.title or "").strip()
    clip = Clip(
        user_id=user.id,
        # Until the download reveals the real title, show the link itself.
        title=title or url,
        source_type=SourceType.URL,
        source_url=url,
    )
    session.add(clip)
    session.flush()
    set_clip_tags(session, clip, request.tags)
    session.commit()

    start_import(
        session,
        queue,
        user,
        clip,
        {"source": SourceType.URL, "url": url, "title_given": bool(title)},
        request.provider,
    )
    return clips_to_read(session, [clip])[0]


@router.post("/clips/{clip_id}/retry", response_model=ClipRead)
def retry_import(
    clip_id: int, user: CurrentUser, session: SessionDep, queue: JobQueueDep, storage: StorageDep
) -> ClipRead:
    clip = get_clip_or_404(session, user, clip_id)
    if clip.status != ClipStatus.FAILED:
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a failed import can be retried.")

    last_job = session.exec(
        select(Job).where(Job.clip_id == clip.id).order_by(col(Job.id).desc())
    ).first()
    if last_job is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "There is no import to retry.")
    payload = dict(last_job.payload)
    source_key = payload.get("source_key")
    if source_key and not storage.exists(source_key):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "The uploaded file is gone. Please upload it again."
        )

    clip.status = ClipStatus.IMPORTING
    session.add(clip)
    provider = payload.pop("provider", None)
    # A retry I asked for starts with a fresh allowance of automatic restarts.
    payload.pop("restarts", None)
    start_import(session, queue, user, clip, payload, provider)
    return clips_to_read(session, [clip])[0]


# --- Reading -----------------------------------------------------------------


@router.get("/clips", response_model=list[ClipRead])
def list_clips(
    user: CurrentUser,
    session: SessionDep,
    q: Annotated[str | None, Query(description="Search in titles")] = None,
    tag: str | None = None,
    difficulty: Annotated[int | None, Query(ge=1, le=5)] = None,
    study_status: StudyStatus | None = None,
) -> list[ClipRead]:
    query = select(Clip).where(Clip.user_id == user.id)
    if q and q.strip():
        query = query.where(col(Clip.title).icontains(q.strip(), autoescape=True))
    if difficulty is not None:
        query = query.where(Clip.difficulty == difficulty)
    if study_status is not None:
        query = query.where(Clip.study_status == study_status)
    if tag:
        tagged = (
            select(ClipTag.clip_id)
            .join(Tag, col(Tag.id) == col(ClipTag.tag_id))
            .where(Tag.user_id == user.id, Tag.name == tag.strip().lower())
        )
        query = query.where(col(Clip.id).in_(tagged))
    clips = session.exec(query.order_by(col(Clip.created_at).desc(), col(Clip.id).desc())).all()
    return clips_to_read(session, list(clips))


@router.get("/tags", response_model=list[TagCount])
def list_tags(user: CurrentUser, session: SessionDep) -> list[TagCount]:
    rows = session.exec(
        select(Tag.name, func.count(col(ClipTag.clip_id)))
        .join(ClipTag, col(ClipTag.tag_id) == col(Tag.id))
        .where(Tag.user_id == user.id)
        .group_by(Tag.name)
        .order_by(Tag.name)
    ).all()
    return [TagCount(name=name, count=count) for name, count in rows]


def build_clip_detail(session: Session, clip: Clip) -> ClipDetail:
    """A clip with all of its sentences, in order."""
    sentences = session.exec(
        select(Sentence).where(Sentence.clip_id == clip.id).order_by(col(Sentence.position))
    ).all()
    summary = clips_to_read(session, [clip])[0]
    return ClipDetail(
        **summary.model_dump(),
        sentences=[SentenceRead(**sentence.model_dump()) for sentence in sentences],
    )


@router.get("/clips/{clip_id}", response_model=ClipDetail)
def read_clip(clip_id: int, user: CurrentUser, session: SessionDep) -> ClipDetail:
    return build_clip_detail(session, get_clip_or_404(session, user, clip_id))


@router.get("/clips/{clip_id}/audio")
def clip_audio(
    clip_id: int, user: CurrentUser, session: SessionDep, storage: StorageDep
) -> Response:
    clip = get_clip_or_404(session, user, clip_id)
    if clip.audio_key is None or not storage.exists(clip.audio_key):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This clip has no audio yet")
    path = storage.direct_path(clip.audio_key)
    if path is not None:
        # FileResponse handles Range requests, which the player needs for seeking.
        return FileResponse(path, media_type="audio/mp4")
    return StreamingResponse(storage.open(clip.audio_key), media_type="audio/mp4")


@router.get("/clips/{clip_id}/peaks", response_model=list[float])
def clip_peaks(
    clip_id: int, user: CurrentUser, session: SessionDep, storage: StorageDep
) -> Response:
    clip = get_clip_or_404(session, user, clip_id)
    if clip.peaks_key is None or not storage.exists(clip.peaks_key):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This clip has no waveform yet")
    with storage.open(clip.peaks_key) as stored:
        return Response(stored.read(), media_type="application/json")


# --- Editing -----------------------------------------------------------------


@router.patch("/clips/{clip_id}", response_model=ClipRead)
def update_clip(
    clip_id: int, changes: ClipUpdate, user: CurrentUser, session: SessionDep
) -> ClipRead:
    clip = get_clip_or_404(session, user, clip_id)
    sent = changes.model_dump(exclude_unset=True)
    if sent.get("title"):
        clip.title = sent["title"].strip()
    # Difficulty may be sent as null to clear the rating.
    if "difficulty" in sent:
        clip.difficulty = sent["difficulty"]
    if sent.get("study_status"):
        clip.study_status = sent["study_status"]
    if sent.get("tags") is not None:
        set_clip_tags(session, clip, sent["tags"])
    clip.updated_at = utcnow()
    session.add(clip)
    session.commit()
    return clips_to_read(session, [clip])[0]


@router.delete("/clips/{clip_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_clip(clip_id: int, user: CurrentUser, session: SessionDep, storage: StorageDep) -> None:
    clip = get_clip_or_404(session, user, clip_id)
    # The database deletes the clip's sentences and jobs with it (ON DELETE CASCADE).
    # An import that is running notices the clip is gone and stops.
    session.delete(clip)
    session.commit()
    storage.delete_prefix(f"clips/{clip_id}")
