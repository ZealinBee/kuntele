"""The FastAPI application."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlmodel import Session

from app import __version__
from app.api import api_router
from app.config import get_settings
from app.db import get_engine
from app.deps import ensure_default_user
from app.jobs import get_job_queue


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    settings.media_dir.mkdir(parents=True, exist_ok=True)
    try:
        with Session(get_engine()) as session:
            ensure_default_user(session, settings)
    except (OperationalError, ProgrammingError) as error:
        raise RuntimeError(
            "The database is not set up. Run `make migrate` (or `make dev`, which does it for you)."
        ) from error
    # Start the background worker; it also picks up imports left unfinished.
    job_queue = get_job_queue()
    job_queue.start()
    yield
    job_queue.stop()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Kuuntele", version=__version__, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(api_router)
    return app


app = create_app()
