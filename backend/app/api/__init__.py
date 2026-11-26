"""HTTP API. Every router is mounted under /api."""

from fastapi import APIRouter

from app.api import (
    clips,
    cycle,
    dashboard,
    dictation,
    export,
    listening,
    review,
    sentences,
    settings,
    system,
    vocabulary,
)

api_router = APIRouter(prefix="/api")
api_router.include_router(system.router)
api_router.include_router(settings.router)
api_router.include_router(clips.router)
api_router.include_router(sentences.router)
api_router.include_router(dictation.router)
api_router.include_router(vocabulary.router)
api_router.include_router(cycle.router)
api_router.include_router(review.router)
api_router.include_router(listening.router)
api_router.include_router(dashboard.router)
api_router.include_router(export.router)
