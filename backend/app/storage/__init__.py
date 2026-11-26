"""Media file storage. Use `get_storage()`; do not build paths by hand."""

from functools import lru_cache

from app.config import get_settings
from app.storage.base import Storage
from app.storage.local import LocalStorage

__all__ = ["Storage", "get_storage"]


@lru_cache
def get_storage() -> Storage:
    settings = get_settings()
    if settings.storage_backend == "local":
        return LocalStorage(settings.media_dir)
    raise ValueError(f"Unknown storage backend: {settings.storage_backend}")
