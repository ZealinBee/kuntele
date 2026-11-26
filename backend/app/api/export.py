"""Downloads: the Anki export."""

import shutil
import tempfile
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from app.deps import CurrentUser, SessionDep
from app.services.export import build_anki_export
from app.storage import Storage, get_storage

router = APIRouter(prefix="/export", tags=["export"])


@router.get("/anki")
def export_for_anki(
    user: CurrentUser, session: SessionDep, storage: Annotated[Storage, Depends(get_storage)]
) -> FileResponse:
    """A zip with vocabulary and review sentences as CSV, plus their audio snippets."""
    work_dir = Path(tempfile.mkdtemp(prefix="kuuntele-export-"))
    try:
        archive = build_anki_export(session, user, storage, work_dir)
    except Exception:
        shutil.rmtree(work_dir, ignore_errors=True)
        raise
    return FileResponse(
        archive,
        media_type="application/zip",
        filename="kuuntele-anki.zip",
        # Remove the temporary files once the download has been sent.
        background=BackgroundTask(shutil.rmtree, work_dir, ignore_errors=True),
    )
