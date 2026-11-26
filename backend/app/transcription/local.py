"""Transcription that runs on this machine: mlx-whisper and faster-whisper."""

import importlib
import threading
from pathlib import Path
from typing import Any

from app.transcription.base import (
    ProgressCallback,
    Segment,
    TranscriptionError,
    TranscriptionResult,
    Word,
    initial_prompt_for,
)

# mlx-whisper loads models from Hugging Face repos with these names.
MLX_REPOS = {
    "large-v3": "mlx-community/whisper-large-v3-mlx",
    "large-v3-turbo": "mlx-community/whisper-large-v3-turbo",
    "medium": "mlx-community/whisper-medium-mlx",
    "small": "mlx-community/whisper-small-mlx",
    "base": "mlx-community/whisper-base-mlx",
    "tiny": "mlx-community/whisper-tiny",
}

# Patching the progress bar below touches module state, so only one
# mlx transcription may run at a time.
_mlx_lock = threading.Lock()


class _ProgressBar:
    """Stands in for tqdm's progress bar and forwards progress to a callback."""

    def __init__(self, on_progress: ProgressCallback, total: int) -> None:
        self._on_progress = on_progress
        self._total = max(total, 1)
        self._done = 0

    def __enter__(self) -> "_ProgressBar":
        return self

    def __exit__(self, *_exc: object) -> None:
        return None

    def update(self, amount: int) -> None:
        self._done += amount
        self._on_progress(min(self._done / self._total, 1.0))


class _TqdmStandIn:
    """Replaces the `tqdm` module inside mlx_whisper for one call."""

    def __init__(self, on_progress: ProgressCallback) -> None:
        self._on_progress = on_progress

    def tqdm(self, *_args: Any, total: int = 0, **_kwargs: Any) -> _ProgressBar:
        return _ProgressBar(self._on_progress, total)


class MlxWhisperProvider:
    """Whisper on Apple Silicon GPUs through MLX."""

    name = "mlx"

    def __init__(self, model: str) -> None:
        self.model = model

    def transcribe(
        self, audio_path: Path, language: str, on_progress: ProgressCallback
    ) -> TranscriptionResult:
        try:
            import mlx_whisper

            # `mlx_whisper.transcribe` names both a module and the function the
            # package re-exports from it; this fetches the module.
            mlx_transcribe_module = importlib.import_module("mlx_whisper.transcribe")
        except ImportError as error:
            raise TranscriptionError(
                "mlx-whisper is not installed. Run `make setup` on an Apple Silicon Mac."
            ) from error

        repo = MLX_REPOS.get(self.model, self.model)
        with _mlx_lock:
            # mlx-whisper only reports progress through a tqdm bar. Swapping its
            # tqdm for a stand-in is the one way to surface that progress.
            original_tqdm = mlx_transcribe_module.tqdm
            mlx_transcribe_module.tqdm = _TqdmStandIn(on_progress)
            try:
                output = mlx_whisper.transcribe(
                    str(audio_path),
                    path_or_hf_repo=repo,
                    language=language,
                    word_timestamps=True,
                    initial_prompt=initial_prompt_for(language),
                    # Each 30 s window sees the text before it. That carries the
                    # colloquial style set by the prompt through the whole clip.
                    condition_on_previous_text=True,
                    verbose=None,
                )
            except Exception as error:
                raise TranscriptionError(f"Local transcription failed: {error}") from error
            finally:
                mlx_transcribe_module.tqdm = original_tqdm

        segments = [
            Segment(
                text=raw["text"].strip(),
                start=float(raw["start"]),
                end=float(raw["end"]),
                words=[
                    Word(
                        text=word["word"].strip(),
                        start=float(word["start"]),
                        end=float(word["end"]),
                        prob=float(word["probability"]) if "probability" in word else None,
                    )
                    for word in raw.get("words", [])
                    if word["word"].strip()
                ],
            )
            for raw in output["segments"]
        ]
        return TranscriptionResult(segments=segments, provider=self.name, model=self.model)


def pick_faster_whisper_device() -> tuple[str, str]:
    """Choose (device, compute_type) for faster-whisper on this machine."""
    try:
        import ctranslate2

        if ctranslate2.get_cuda_device_count() > 0:
            return "cuda", "float16"
    except Exception:
        pass
    # int8 is the fastest setting on CPUs, with little loss in accuracy.
    return "cpu", "int8"


class FasterWhisperProvider:
    """Whisper through CTranslate2: NVIDIA GPUs, or any CPU."""

    name = "faster_whisper"

    def __init__(self, model: str) -> None:
        self.model = model

    def transcribe(
        self, audio_path: Path, language: str, on_progress: ProgressCallback
    ) -> TranscriptionResult:
        try:
            from faster_whisper import WhisperModel
        except ImportError as error:
            raise TranscriptionError(
                "faster-whisper is not installed. Run `uv sync --extra faster` in backend/."
            ) from error

        device, compute_type = pick_faster_whisper_device()
        try:
            model = WhisperModel(self.model, device=device, compute_type=compute_type)
            raw_segments, info = model.transcribe(
                str(audio_path),
                language=language,
                word_timestamps=True,
                initial_prompt=initial_prompt_for(language),
                condition_on_previous_text=True,
                vad_filter=True,
            )
            segments = []
            # Segments arrive one by one as they are decoded.
            for raw in raw_segments:
                segments.append(
                    Segment(
                        text=raw.text.strip(),
                        start=raw.start,
                        end=raw.end,
                        words=[
                            Word(
                                text=word.word.strip(),
                                start=word.start,
                                end=word.end,
                                prob=word.probability,
                            )
                            for word in (raw.words or [])
                            if word.word.strip()
                        ],
                    )
                )
                if info.duration:
                    on_progress(min(raw.end / info.duration, 1.0))
        except Exception as error:
            raise TranscriptionError(f"Local transcription failed: {error}") from error
        return TranscriptionResult(segments=segments, provider=self.name, model=self.model)
