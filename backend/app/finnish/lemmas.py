"""Dictionary forms (lemmas) of Finnish words, from Voikko.

Voikko is optional. `get_lemmatizer()` returns None when the native library
or its Finnish dictionary is not installed, and everything that uses lemmas
has a fallback for that case.
"""

import ctypes
import logging
from functools import lru_cache
from pathlib import Path
from typing import Protocol

from app.config import get_settings

logger = logging.getLogger(__name__)

# Where the native library usually lives when it is not on the default search path.
_COMMON_LIBRARY_DIRS = ("/opt/homebrew/lib", "/usr/local/lib", "/opt/local/lib")
# The library's file name on macOS, Linux and Windows.
_LIBRARY_NAMES = ("libvoikko.1.dylib", "libvoikko.so.1", "libvoikko-1.dll")


class Lemmatizer(Protocol):
    def lemmas(self, word: str) -> set[str]:
        """Every dictionary form `word` could be an inflection of (lowercase)."""


class VoikkoLemmatizer:
    def __init__(self, voikko) -> None:
        self._voikko = voikko

    def lemmas(self, word: str) -> set[str]:
        # A word can be ambiguous: "kuusi" is both "six" and "spruce".
        found = {
            analysis["BASEFORM"].lower()
            for analysis in self._voikko.analyze(word)
            if analysis.get("BASEFORM")
        }
        # Unknown to the dictionary (a name, slang): it can only match itself.
        return found or {word.lower()}


def _library_dir() -> str | None | bool:
    """Find where the native Voikko library can be loaded from.

    Returns a directory, None for "on the default search path", or False if it
    cannot be loaded at all. Checking first avoids constructing a Voikko object
    that fails halfway, which the binding handles noisily.
    """
    configured = get_settings().voikko_library_path
    for directory in [configured or None, None, *_COMMON_LIBRARY_DIRS]:
        for name in _LIBRARY_NAMES:
            try:
                ctypes.CDLL(str(Path(directory) / name) if directory else name)
            except OSError:
                continue
            return directory
    return False


def _open_voikko():
    """Start Voikko; return None if the library or its dictionary is missing."""
    try:
        import libvoikko
    except ImportError:
        return None

    directory = _library_dir()
    if directory is False:
        logger.info("Voikko is not available: the native library was not found")
        return None
    try:
        if directory:
            libvoikko.Voikko.setLibrarySearchPath(directory)
        return libvoikko.Voikko("fi", path=get_settings().voikko_dictionary_path or None)
    except Exception as error:  # most likely the Finnish dictionary is missing
        logger.info("Voikko is not available: %s", error)
        return None


@lru_cache
def get_lemmatizer() -> Lemmatizer | None:
    """The Voikko lemmatizer, or None if Voikko is not installed."""
    voikko = _open_voikko()
    return VoikkoLemmatizer(voikko) if voikko is not None else None
