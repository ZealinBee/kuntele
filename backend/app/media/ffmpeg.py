"""Audio work done by ffmpeg: probing, converting, measuring."""

import json
import re
import shutil
import subprocess
from array import array
from pathlib import Path


class MediaError(Exception):
    """A media file could not be processed, for a reason worth showing to the user."""


def require_ffmpeg() -> None:
    if shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None:
        raise MediaError("ffmpeg is not installed. Install it with: brew install ffmpeg")


def _run(command: list[str]) -> subprocess.CompletedProcess[bytes]:
    require_ffmpeg()
    result = subprocess.run(command, capture_output=True)
    if result.returncode != 0:
        # The last line of ffmpeg's output is the actual error.
        lines = result.stderr.decode(errors="replace").strip().splitlines()
        raise MediaError(lines[-1] if lines else "ffmpeg failed")
    return result


def probe_duration(path: Path) -> float:
    """Length of the audio in seconds. Raises MediaError if there is no audio."""
    result = _run(
        [
            "ffprobe", "-v", "error", "-select_streams", "a:0",
            "-show_entries", "format=duration:stream=codec_type",
            "-of", "json", str(path),
        ]
    )  # fmt: skip
    info = json.loads(result.stdout or b"{}")
    if not info.get("streams"):
        raise MediaError("This file has no audio track.")
    try:
        return float(info["format"]["duration"])
    except (KeyError, ValueError) as error:
        raise MediaError("Could not read the length of this file.") from error


def make_playback_audio(source: Path, target: Path) -> None:
    """Convert anything to the app's playback format.

    AAC in an .m4a container plays and seeks accurately in every browser.
    Loudness is normalized so quiet podcasts and loud broadcasts sound alike.
    """
    _run(
        [
            "ffmpeg", "-y", "-v", "error", "-i", str(source),
            "-vn", "-map", "0:a:0",
            "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-ac", "1", "-ar", "44100",
            "-c:a", "aac", "-b:a", "96k",
            "-movflags", "+faststart",
            str(target),
        ]
    )  # fmt: skip


def make_transcription_wav(source: Path, target: Path) -> None:
    """16 kHz mono WAV: the input format Whisper expects."""
    _run(
        [
            "ffmpeg", "-y", "-v", "error", "-i", str(source),
            "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le",
            str(target),
        ]
    )  # fmt: skip


def make_upload_audio(source: Path, target: Path, start: float, duration: float) -> None:
    """A small MP3 of one stretch of audio, for sending to a hosted API."""
    _run(
        [
            "ffmpeg", "-y", "-v", "error",
            "-ss", f"{start:.3f}", "-t", f"{duration:.3f}", "-i", str(source),
            "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "48k",
            str(target),
        ]
    )  # fmt: skip


def cut_snippet(source: Path, target: Path, start: float, end: float) -> None:
    """Save one stretch of a clip as an MP3, for use on a flashcard.

    A little audio is kept on each side so that no syllable is clipped.
    """
    begin = max(start - 0.1, 0.0)
    _run(
        [
            "ffmpeg", "-y", "-v", "error",
            "-ss", f"{begin:.3f}", "-t", f"{end + 0.2 - begin:.3f}", "-i", str(source),
            "-vn", "-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k",
            str(target),
        ]
    )  # fmt: skip


def compute_peaks(source: Path, buckets_per_second: int = 20) -> list[float]:
    """The waveform outline: the loudest sample in each small slice, from 0 to 1.

    Precomputing this lets the player draw a long clip's waveform instantly
    instead of decoding the whole file in the browser.
    """
    sample_rate = 8000
    result = _run(
        [
            "ffmpeg", "-v", "error", "-i", str(source),
            "-vn", "-ac", "1", "-ar", str(sample_rate), "-f", "s16le", "-",
        ]
    )  # fmt: skip
    samples = array("h")
    samples.frombytes(result.stdout[: len(result.stdout) // 2 * 2])
    bucket_size = sample_rate // buckets_per_second
    peaks = []
    for offset in range(0, len(samples), bucket_size):
        chunk = samples[offset : offset + bucket_size]
        peaks.append(round(max(max(chunk), -min(chunk)) / 32768, 3))
    return peaks


_SILENCE_START = re.compile(r"silence_start: (-?[\d.]+)")
_SILENCE_END = re.compile(r"silence_end: (-?[\d.]+)")


def detect_silences(source: Path, min_silence: float = 0.4) -> list[tuple[float, float]]:
    """(start, end) of each pause in the audio, in seconds."""
    require_ffmpeg()
    result = subprocess.run(
        [
            "ffmpeg", "-v", "info", "-i", str(source),
            "-af", f"silencedetect=noise=-35dB:d={min_silence}", "-f", "null", "-",
        ],
        capture_output=True,
    )  # fmt: skip
    log = result.stderr.decode(errors="replace")
    starts = [max(float(match), 0.0) for match in _SILENCE_START.findall(log)]
    ends = [float(match) for match in _SILENCE_END.findall(log)]
    return list(zip(starts, ends, strict=False))
