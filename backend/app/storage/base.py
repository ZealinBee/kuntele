"""The storage interface for media files.

Code refers to files by *key* (for example "clips/12/audio.m4a"), never by
path. The local adapter maps keys to files on disk; an S3-compatible adapter
can be added later without touching the callers.
"""

from contextlib import AbstractContextManager
from pathlib import Path
from typing import BinaryIO, Protocol


class Storage(Protocol):
    def save(self, key: str, data: BinaryIO) -> None:
        """Store the contents of `data` under `key`, replacing any existing file."""

    def save_file(self, key: str, source: Path) -> None:
        """Store a file that already exists on local disk under `key`."""

    def open(self, key: str) -> BinaryIO:
        """Open the stored file for reading."""

    def local_path(self, key: str) -> AbstractContextManager[Path]:
        """Yield a real file path for tools such as ffmpeg that need one.

        For remote storage this downloads to a temporary file and cleans it up
        when the context exits.
        """

    def direct_path(self, key: str) -> Path | None:
        """A permanent local path for the file, or None if storage is remote.

        The API uses this to serve audio straight from disk with seeking.
        """

    def exists(self, key: str) -> bool: ...

    def delete(self, key: str) -> None:
        """Delete the file. Deleting a missing key is not an error."""

    def delete_prefix(self, prefix: str) -> None:
        """Delete every file whose key starts with `prefix`."""
