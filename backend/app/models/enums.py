"""String enums used by the models.

They are stored as plain strings rather than database enum types, so adding a
value never needs a schema migration.
"""

from enum import StrEnum


class SourceType(StrEnum):
    UPLOAD = "upload"
    URL = "url"


class ClipStatus(StrEnum):
    """Where a clip is in the import pipeline."""

    IMPORTING = "importing"
    READY = "ready"
    FAILED = "failed"


class StudyStatus(StrEnum):
    """How far I have worked through a clip."""

    NEW = "new"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"


class JobStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"


class SessionStatus(StrEnum):
    ACTIVE = "active"
    PAUSED = "paused"
    COMPLETED = "completed"


class CycleStep(StrEnum):
    GIST = "gist"
    DETAIL = "detail"
    REVEAL = "reveal"
    DICTATE = "dictate"
    FINAL = "final"


class AttemptContext(StrEnum):
    CYCLE = "cycle"
    REVIEW = "review"
    PRACTICE = "practice"


class ListeningKind(StrEnum):
    EXTENSIVE = "extensive"
    INTENSIVE = "intensive"


class ErrorCategory(StrEnum):
    MISSING_WORD = "missing_word"
    EXTRA_WORD = "extra_word"
    WRONG_ENDING = "wrong_ending"
    VOWEL_LENGTH = "vowel_length"
    CONSONANT_LENGTH = "consonant_length"
    UMLAUT = "umlaut"
    NUMBER = "number"
    WRONG_WORD = "wrong_word"
