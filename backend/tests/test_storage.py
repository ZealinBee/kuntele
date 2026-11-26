import io
from pathlib import Path

import pytest

from app.storage.local import LocalStorage


def test_save_open_delete_roundtrip(tmp_path: Path) -> None:
    storage = LocalStorage(tmp_path)
    storage.save("clips/1/audio.m4a", io.BytesIO(b"sound"))

    assert storage.exists("clips/1/audio.m4a")
    with storage.open("clips/1/audio.m4a") as stored:
        assert stored.read() == b"sound"
    with storage.local_path("clips/1/audio.m4a") as path:
        assert path.read_bytes() == b"sound"

    storage.delete("clips/1/audio.m4a")
    assert not storage.exists("clips/1/audio.m4a")
    storage.delete("clips/1/audio.m4a")  # deleting twice is fine


def test_delete_prefix_removes_everything_under_it(tmp_path: Path) -> None:
    storage = LocalStorage(tmp_path)
    storage.save("clips/1/audio.m4a", io.BytesIO(b"a"))
    storage.save("clips/1/peaks.json", io.BytesIO(b"p"))
    storage.save("clips/2/audio.m4a", io.BytesIO(b"b"))

    storage.delete_prefix("clips/1")

    assert not storage.exists("clips/1/audio.m4a")
    assert storage.exists("clips/2/audio.m4a")


@pytest.mark.parametrize("key", ["../outside.txt", "/etc/passwd", "clips/../../x", ""])
def test_keys_cannot_escape_the_root(tmp_path: Path, key: str) -> None:
    storage = LocalStorage(tmp_path / "media")
    with pytest.raises(ValueError):
        storage.save(key, io.BytesIO(b"x"))
