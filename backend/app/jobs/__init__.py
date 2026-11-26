"""Background jobs. Use `get_job_queue()` to schedule one."""

from functools import lru_cache

from app.db import get_engine
from app.jobs.base import JobContext, JobFailed, JobQueue, register_handler
from app.jobs.inprocess import InProcessJobQueue

__all__ = ["JobContext", "JobFailed", "JobQueue", "get_job_queue", "register_handler"]


@lru_cache
def get_job_queue() -> InProcessJobQueue:
    return InProcessJobQueue(get_engine())
