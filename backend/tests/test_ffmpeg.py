"""Checks against the real ffmpeg. Skipped when ffmpeg is not installed."""

import math
import shutil
import struct
import wave
from pathlib import Path

import pytest

from app.media import ffmpeg
from app.media.ffmpeg import MediaError

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not installed")

SAMPLE_RATE = 16000


def write_wav(path: Path, parts: list[tuple[str, float]]) -> None:
    """Write a WAV made of ("tone" | "silence", seconds) parts."""
    frames = bytearray()
    for kind, seconds in parts:
        for index in range(int(SAMPLE_RATE * seconds)):
            value = 0.5 * math.sin(2 * math.pi * 440 * index / SAMPLE_RATE) if kind == "tone" else 0
            frames += struct.pack("<h", int(value * 32767))
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(SAMPLE_RATE)
        wav.writeframes(bytes(frames))


@pytest.fixture
def tone_with_pause(tmp_path: Path) -> Path:
    path = tmp_path / "tone.wav"
    write_wav(path, [("tone", 1.0), ("silence", 1.0), ("tone", 1.0)])
    return path


def test_probe_duration(tone_with_pause: Path) -> None:
    assert ffmpeg.probe_duration(tone_with_pause) == pytest.approx(3.0, abs=0.05)


def test_probe_rejects_files_that_are_not_media(tmp_path: Path) -> None:
    text_file = tmp_path / "notes.mp3"
    text_file.write_text("this is not audio")
    with pytest.raises(MediaError):
        ffmpeg.probe_duration(text_file)


def test_playback_audio_keeps_the_length(tone_with_pause: Path, tmp_path: Path) -> None:
    target = tmp_path / "audio.m4a"
    ffmpeg.make_playback_audio(tone_with_pause, target)
    assert ffmpeg.probe_duration(target) == pytest.approx(3.0, abs=0.15)


def test_transcription_wav_is_16khz_mono(tone_with_pause: Path, tmp_path: Path) -> None:
    target = tmp_path / "speech.wav"
    ffmpeg.make_transcription_wav(tone_with_pause, target)
    with wave.open(str(target)) as wav:
        assert (wav.getframerate(), wav.getnchannels()) == (16000, 1)


def test_peaks_follow_the_loudness(tone_with_pause: Path) -> None:
    peaks = ffmpeg.compute_peaks(tone_with_pause, buckets_per_second=20)
    assert len(peaks) == pytest.approx(60, abs=2)
    assert all(0.0 <= peak <= 1.0 for peak in peaks)
    assert min(peaks[2:18]) > 0.3, "the tone is loud"
    assert max(peaks[22:38]) < 0.05, "the pause is quiet"


def test_detect_silences_finds_the_pause(tone_with_pause: Path) -> None:
    silences = ffmpeg.detect_silences(tone_with_pause)
    assert len(silences) == 1
    start, end = silences[0]
    assert start == pytest.approx(1.0, abs=0.1)
    assert end == pytest.approx(2.0, abs=0.1)


def test_upload_audio_cuts_the_requested_stretch(tone_with_pause: Path, tmp_path: Path) -> None:
    target = tmp_path / "chunk.mp3"
    ffmpeg.make_upload_audio(tone_with_pause, target, start=0.5, duration=1.5)
    assert ffmpeg.probe_duration(target) == pytest.approx(1.5, abs=0.15)
