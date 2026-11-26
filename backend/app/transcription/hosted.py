"""Hosted transcription: OpenAI and Groq.

Both expose the same OpenAI-style `/audio/transcriptions` endpoint, so one
class serves both. They cap uploads at 25 MB, so long audio is cut into
chunks at pauses, transcribed chunk by chunk, and stitched back together.
"""

import tempfile
from pathlib import Path

import httpx

from app.media import ffmpeg
from app.transcription.base import (
    ProgressCallback,
    Segment,
    TranscriptionError,
    TranscriptionResult,
    Word,
    initial_prompt_for,
)

# 10 minutes of 48 kbps MP3 is about 3.6 MB, well under the 25 MB limit.
MAX_CHUNK_SECONDS = 600.0
# How far from the ideal cut point we will look for a pause to cut at.
CUT_SEARCH_WINDOW = 30.0


def plan_chunks(
    duration: float,
    silences: list[tuple[float, float]],
    max_chunk: float = MAX_CHUNK_SECONDS,
    window: float = CUT_SEARCH_WINDOW,
) -> list[tuple[float, float]]:
    """Split [0, duration] into (start, end) chunks no longer than `max_chunk`.

    Each cut is placed in the middle of a pause near the limit when there is
    one, so that no word is sliced in half. Without a pause, it cuts at the limit.
    """
    chunks: list[tuple[float, float]] = []
    start = 0.0
    while duration - start > max_chunk:
        limit = start + max_chunk
        midpoints = [(a + b) / 2 for a, b in silences]
        candidates = [point for point in midpoints if limit - window <= point <= limit]
        cut = max(candidates) if candidates else limit
        chunks.append((start, cut))
        start = cut
    chunks.append((start, duration))
    return chunks


class OpenAICompatibleProvider:
    def __init__(self, name: str, base_url: str, api_key: str, model: str) -> None:
        self.name = name
        self.model = model
        self._base_url = base_url
        self._api_key = api_key

    def transcribe(
        self, audio_path: Path, language: str, on_progress: ProgressCallback
    ) -> TranscriptionResult:
        duration = ffmpeg.probe_duration(audio_path)
        chunks = plan_chunks(duration, ffmpeg.detect_silences(audio_path))
        segments: list[Segment] = []

        with (
            tempfile.TemporaryDirectory() as work_dir,
            httpx.Client(base_url=self._base_url, timeout=600) as client,
        ):
            for index, (start, end) in enumerate(chunks):
                chunk_path = Path(work_dir) / f"chunk-{index}.mp3"
                ffmpeg.make_upload_audio(audio_path, chunk_path, start, end - start)
                body = self._request(client, chunk_path, language)
                segments.extend(parse_verbose_json(body, offset=start))
                on_progress(end / duration if duration else 1.0)

        return TranscriptionResult(segments=segments, provider=self.name, model=self.model)

    def _request(self, client: httpx.Client, chunk_path: Path, language: str) -> dict:
        data: list[tuple[str, str]] = [
            ("model", self.model),
            ("language", language),
            ("response_format", "verbose_json"),
            ("timestamp_granularities[]", "word"),
            ("timestamp_granularities[]", "segment"),
            ("temperature", "0"),
        ]
        prompt = initial_prompt_for(language)
        if prompt:
            data.append(("prompt", prompt))
        try:
            with chunk_path.open("rb") as audio:
                response = client.post(
                    "/audio/transcriptions",
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    data=data,
                    files={"file": (chunk_path.name, audio, "audio/mpeg")},
                )
        except httpx.HTTPError as error:
            raise TranscriptionError(f"Could not reach {self.name}: {error}") from error

        if response.status_code == 401:
            raise TranscriptionError(f"The {self.name} API key was rejected.")
        if response.status_code == 429:
            raise TranscriptionError(f"{self.name} rate limit reached. Try again in a minute.")
        if response.status_code >= 400:
            raise TranscriptionError(
                f"{self.name} returned an error ({response.status_code}): {response.text[:200]}"
            )
        return response.json()


def parse_verbose_json(body: dict, offset: float = 0.0) -> list[Segment]:
    """Turn an OpenAI-style `verbose_json` response into segments.

    The response lists segments and words separately, so each word is filed
    under the segment whose time span contains its midpoint. `offset` shifts
    every timestamp, for chunks that start partway into the audio.
    """
    words = [
        Word(text=raw["word"].strip(), start=raw["start"] + offset, end=raw["end"] + offset)
        for raw in body.get("words") or []
        if raw.get("word", "").strip()
    ]
    segments = [
        Segment(text=raw["text"].strip(), start=raw["start"] + offset, end=raw["end"] + offset)
        for raw in body.get("segments") or []
    ]
    if not segments and body.get("text", "").strip():
        end = words[-1].end if words else offset + float(body.get("duration") or 0.0)
        segments = [Segment(text=body["text"].strip(), start=offset, end=end)]

    for word in words:
        midpoint = (word.start + word.end) / 2
        home = next((s for s in segments if s.start <= midpoint <= s.end), None)
        if home is None and segments:
            # Outside every span (timings can be slightly off): use the nearest segment.
            home = min(segments, key=lambda s: min(abs(s.start - midpoint), abs(s.end - midpoint)))
        if home is not None:
            home.words.append(word)
    return segments
