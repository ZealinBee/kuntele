"""The transcription interface and the data every provider returns."""

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Protocol

# Called with a fraction from 0.0 to 1.0 as transcription advances.
ProgressCallback = Callable[[float], None]


class TranscriptionError(Exception):
    """Transcription failed for a reason worth showing to the user."""


@dataclass
class Word:
    text: str
    start: float
    end: float
    prob: float | None = None


@dataclass
class Segment:
    """A stretch of speech as the model chunked it (not yet a sentence)."""

    text: str
    start: float
    end: float
    words: list[Word] = field(default_factory=list)


@dataclass
class TranscriptionResult:
    segments: list[Segment]
    provider: str
    model: str

    @property
    def words(self) -> list[Word]:
        return [word for segment in self.segments for word in segment.words]


class TranscriptionProvider(Protocol):
    """One way of turning audio into text with word timestamps."""

    name: str
    model: str

    def transcribe(
        self, audio_path: Path, language: str, on_progress: ProgressCallback
    ) -> TranscriptionResult:
        """Transcribe a 16 kHz mono WAV file."""


# A prompt in colloquial Finnish nudges Whisper to write what was actually
# said (mä, oon, mennään) instead of tidying it into written Finnish.
FINNISH_PROMPT = "No niin, mä oon sitä mieltä, että tää on ihan hyvä juttu. Mennäänks me sit sinne?"


def initial_prompt_for(language: str) -> str | None:
    return FINNISH_PROMPT if language == "fi" else None


def ensure_word_timestamps(result: TranscriptionResult) -> TranscriptionResult:
    """Give every segment word timestamps, estimating them when missing.

    Providers normally return real word timings. If one does not, the words of
    a segment are spread across its duration in proportion to their length.
    That is rough, but it keeps sentence playback and karaoke highlighting
    usable instead of failing the import.
    """
    for segment in result.segments:
        if segment.words:
            continue
        tokens = segment.text.split()
        if not tokens:
            continue
        total_chars = sum(len(token) for token in tokens)
        duration = max(segment.end - segment.start, 0.0)
        cursor = segment.start
        for token in tokens:
            share = duration * len(token) / total_chars
            segment.words.append(Word(text=token, start=cursor, end=cursor + share))
            cursor += share
    return result
