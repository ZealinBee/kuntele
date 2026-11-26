"""A job queue that runs jobs on one worker thread inside the API server.

One worker means jobs run one at a time, which is what local transcription
wants anyway: two Whisper models at once would fight over memory.
"""

import logging
import queue
import threading

from sqlalchemy import Engine
from sqlmodel import Session, select

from app.jobs.base import JobContext, JobFailed, get_handler, mark_finished
from app.models import Job
from app.models.base import utcnow
from app.models.enums import JobStatus

logger = logging.getLogger(__name__)


class InProcessJobQueue:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine
        self._queue: queue.Queue[int | None] = queue.Queue()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        """Start the worker and pick up jobs left over from a previous run."""
        if self._thread is not None:
            return
        self._recover_unfinished_jobs()
        self._thread = threading.Thread(target=self._work, name="job-worker", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        if self._thread is None:
            return
        self._queue.put(None)
        self._thread = None

    def enqueue(self, job_id: int) -> None:
        self._queue.put(job_id)

    def _recover_unfinished_jobs(self) -> None:
        """Jobs that were running when the server stopped cannot be resumed.

        They are marked as failed, so the UI offers a retry instead of showing
        a progress bar that will never move. Jobs still waiting are queued again.
        """
        with Session(self._engine) as session:
            interrupted = session.exec(select(Job).where(Job.status == JobStatus.RUNNING)).all()
            for job in interrupted:
                mark_finished(session, job, error="Interrupted because the server restarted.")
                self._on_failure(session, job)
            waiting = session.exec(
                select(Job).where(Job.status == JobStatus.QUEUED).order_by(Job.id)
            ).all()
            for job in waiting:
                self._queue.put(job.id)

    def _work(self) -> None:
        while True:
            job_id = self._queue.get()
            if job_id is None:
                return
            try:
                self.run_job(job_id)
            except Exception:
                logger.exception("Job %s crashed outside its handler", job_id)

    def run_job(self, job_id: int) -> None:
        """Run one job to completion. Public so tests can run jobs synchronously."""
        with Session(self._engine) as session:
            job = session.get(Job, job_id)
            if job is None or job.status != JobStatus.QUEUED:
                return
            job.status = JobStatus.RUNNING
            job.started_at = utcnow()
            session.add(job)
            session.commit()
            kind = job.kind

        error: str | None = None
        try:
            get_handler(kind)(JobContext(self._engine, job_id))
        except JobFailed as failure:
            error = str(failure)
        except Exception as crash:
            logger.exception("Job %s (%s) failed", job_id, kind)
            error = f"Unexpected error: {crash}"

        with Session(self._engine) as session:
            job = session.get(Job, job_id)
            if job is None:
                # The clip (and with it the job) was deleted while it ran.
                return
            mark_finished(session, job, error=error)
            if error:
                self._on_failure(session, job)

    @staticmethod
    def _on_failure(session: Session, job: Job) -> None:
        """Mark the clip a failed import belongs to, so the library can show it."""
        from app.models import Clip
        from app.models.enums import ClipStatus

        if job.clip_id is None:
            return
        clip = session.get(Clip, job.clip_id)
        if clip is not None and clip.status == ClipStatus.IMPORTING:
            clip.status = ClipStatus.FAILED
            session.add(clip)
            session.commit()
