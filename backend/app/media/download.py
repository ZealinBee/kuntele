"""Download the audio of a web page (Yle Areena, YouTube, ...) with yt-dlp."""

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

from app.media.ffmpeg import MediaError


@dataclass
class Download:
    path: Path
    title: str | None


def validate_url(url: str) -> str:
    """Accept only ordinary web links; return the cleaned URL."""
    url = url.strip()
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise MediaError("That does not look like a web link. It should start with https://")
    return url


def friendly_download_error(error: Exception) -> str:
    """Explain a yt-dlp failure in words that say what to do about it."""
    text = str(error).lower()
    if type(error).__name__ == "GeoRestrictedError" or any(
        phrase in text
        for phrase in ("geo", "not available in your country", "not available from your location")
    ):
        return (
            "This programme is geo-blocked: it can only be played from certain countries "
            "(Yle Areena often limits programmes to Finland)."
        )
    if "unsupported url" in text:
        return "This site is not supported. Try downloading the file yourself and uploading it."
    if "drm" in text:
        return "This programme is copy-protected (DRM) and cannot be downloaded."
    if any(phrase in text for phrase in ("private video", "sign in", "login", "members-only")):
        return "This video needs a login, so it cannot be downloaded."
    if any(phrase in text for phrase in ("video unavailable", "404", "not found", "removed")):
        return "Nothing was found at this link. It may have been removed or expired."
    if any(phrase in text for phrase in ("timed out", "connection", "resolve", "network")):
        return "Could not connect to the site. Check your internet connection and try again."
    # Fall back to yt-dlp's own message, without its "ERROR: " prefix.
    message = str(error).removeprefix("ERROR: ").strip()
    return f"The download failed: {message[:300]}"


def download_audio(url: str, target_dir: Path, on_progress: Callable[[float], None]) -> Download:
    """Download the best audio track of `url` into `target_dir`."""
    import yt_dlp

    def hook(status: dict) -> None:
        if status.get("status") != "downloading":
            return
        total = status.get("total_bytes") or status.get("total_bytes_estimate")
        if total:
            on_progress(min(status.get("downloaded_bytes", 0) / total, 1.0))

    options = {
        "format": "bestaudio/best",
        "outtmpl": str(target_dir / "download.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "progress_hooks": [hook],
        "retries": 3,
    }
    try:
        with yt_dlp.YoutubeDL(options) as downloader:
            info = downloader.extract_info(url, download=True)
            path = Path(downloader.prepare_filename(info))
    except Exception as error:
        raise MediaError(friendly_download_error(error)) from error

    if not path.exists():
        # The extension can differ from the template when formats are merged.
        matches = sorted(target_dir.glob("download.*"))
        if not matches:
            raise MediaError("The download finished but no file was produced.")
        path = matches[0]
    return Download(path=path, title=info.get("title"))
