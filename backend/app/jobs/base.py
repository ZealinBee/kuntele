"""Background jobs: the interface.

A job is a row in the `jobs` table plus a handler function registered for its
`kind`. The queue decides where and when the handler runs. The in-process
queue (see inprocess.py) runs it on a thread inside the API server; a Redis
based queue such as arq could replace it later without changing handlers.
"""

from collections.abc import Callable
from typing import Protocol

from sqlalchemy import Engine
from sqlmodel import Session

from app.models import Job
from app.models.base import utcnow


class JobFailed(Exception):
    """Raised by a handler to fail the job with a message for the user."""


class JobContext:
    """What a handler gets: its job, and a way to report progress."""

    def __init__(self, engine: Engine, job_id: int) -> None:
        self.engine = engine
        self.job_id = job_id
        self._last_reported = -1.0

    def session(self) -> Session:
        return Session(self.engine)

    def load_job(self) -> Job:
        with self.session() as session:
            job = session.get(Job, self.job_id)
            if job is None:
                raise JobFailed("The job no longer exists.")
            return job

    def progress(self, stage: str, fraction: float, message: str | None = None) -> None:
        """Record the current stage and overall progress (0.0 to 1.0)."""
        with self.session() as session:
            job = session.get(Job, self.job_id)
            if job is None:
                # Deleting a clip deletes its job; stop working on it.
                raise JobFailed("The job no longer exists.")
            job.stage = stage
            job.progress = max(0.0, min(fraction, 1.0))
            job.message = message
            session.add(job)
            session.commit()
        self._last_reported = fraction

    def progress_throttled(self, stage: str, fraction: float, message: str | None = None) -> None:
        """Like `progress`, but skips updates smaller than one percent.

        Transcription reports progress many times a second; writing each one
        to the database would be wasteful.
        """
        if abs(fraction - self._last_reported) >= 0.01:
            self.progress(stage, fraction, message)


JobHandler = Callable[[JobContext], None]

_handlers: dict[str, JobHandler] = {}


def register_handler(kind: str, handler: JobHandler) -> None:
    _handlers[kind] = handler


def get_handler(kind: str) -> JobHandler:
    try:
        return _handlers[kind]
    except KeyError as error:
        raise JobFailed(f"No handler for job kind {kind!r}") from error


class JobQueue(Protocol):
    def enqueue(self, job_id: int) -> None:
        """Schedule the job to run soon. The job row must already be committed."""


def mark_finished(session: Session, job: Job, error: str | None = None) -> None:
    from app.models.enums import JobStatus

    job.status = JobStatus.FAILED if error else JobStatus.SUCCEEDED
    job.error = error
    job.finished_at = utcnow()
    if not error:
        job.progress = 1.0
        job.stage = "done"
        job.message = None
    session.add(job)
    session.commit()
