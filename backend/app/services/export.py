"""Export vocabulary and failed sentences for Anki.

The export is a zip file with two CSV files and a `media` folder of audio
snippets. Each CSV row names its snippet as `[sound:file.mp3]`, which is how
Anki attaches audio to a card.
"""

import csv
import io
import zipfile
from pathlib import Path

from sqlmodel import Session, col, select

from app.media import ffmpeg
from app.media.ffmpeg import MediaError
from app.models import Clip, ReviewCard, Sentence, User, VocabItem
from app.storage import Storage

README = """Kuuntele export for Anki
========================

vocabulary.csv   Saved words: word, form seen, meaning, sentence, audio, source
sentences.csv    Sentences in review: audio, sentence, source
media/           The audio snippets the cards refer to

To import:

1. Copy every file in `media` into Anki's media folder
   (in Anki: Tools > Check Media shows where it is; the folder is called
   collection.media).
2. In Anki choose File > Import and pick vocabulary.csv, then sentences.csv.
   The files say which column is which, so the defaults should be right.
   Choose a note type with enough fields (six for vocabulary, three for
   sentences), or map the columns to the fields you want.

Audio fields look like [sound:kuuntele-s12.mp3]; Anki plays them once the file
is in the media folder.
"""


def _csv(columns: list[str], rows: list[list[str]]) -> str:
    """CSV text with the header lines Anki reads to set itself up."""
    buffer = io.StringIO()
    buffer.write("#separator:Comma\n#html:false\n")
    buffer.write(f"#columns:{','.join(columns)}\n")
    csv.writer(buffer, lineterminator="\n").writerows(rows)
    return buffer.getvalue()


class _SnippetCutter:
    """Cuts audio snippets into a folder, skipping any that cannot be made."""

    def __init__(self, storage: Storage, media_dir: Path) -> None:
        self._storage = storage
        self._media_dir = media_dir
        self.failed = 0

    def cut(self, clip: Clip | None, name: str, start: float | None, end: float | None) -> str:
        """Returns the Anki sound field, or "" if there is no audio for this item."""
        if clip is None or clip.audio_key is None or start is None or end is None:
            return ""
        try:
            if not self._storage.exists(clip.audio_key):
                return ""
            with self._storage.local_path(clip.audio_key) as audio:
                ffmpeg.cut_snippet(audio, self._media_dir / name, start, end)
        except MediaError:
            self.failed += 1
            return ""
        return f"[sound:{name}]"


def build_anki_export(session: Session, user: User, storage: Storage, work_dir: Path) -> Path:
    """Write the export zip into `work_dir` and return its path."""
    media_dir = work_dir / "media"
    media_dir.mkdir()
    cutter = _SnippetCutter(storage, media_dir)
    clips = {clip.id: clip for clip in session.exec(select(Clip).where(Clip.user_id == user.id))}

    vocabulary_rows = []
    words = session.exec(
        select(VocabItem).where(VocabItem.user_id == user.id).order_by(col(VocabItem.id))
    ).all()
    for word in words:
        clip = clips.get(word.clip_id)
        audio = cutter.cut(
            clip, f"kuuntele-v{word.id}.mp3", word.context_start_s, word.context_end_s
        )
        vocabulary_rows.append(
            [
                word.lemma or word.surface,
                word.surface,
                word.gloss or "",
                word.context_text,
                audio,
                clip.title if clip else "",
            ]
        )

    sentence_rows = []
    in_review = session.exec(
        select(Sentence)
        .join(ReviewCard, col(ReviewCard.sentence_id) == col(Sentence.id))
        .where(ReviewCard.user_id == user.id)
        .order_by(col(Sentence.clip_id), col(Sentence.position))
    ).all()
    for sentence in in_review:
        clip = clips.get(sentence.clip_id)
        audio = cutter.cut(clip, f"kuuntele-s{sentence.id}.mp3", sentence.start_s, sentence.end_s)
        sentence_rows.append([audio, sentence.text, clip.title if clip else ""])

    archive = work_dir / "kuuntele-anki.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as bundle:
        bundle.writestr("README.txt", README)
        bundle.writestr(
            "vocabulary.csv",
            _csv(["Word", "Seen as", "Meaning", "Sentence", "Audio", "Source"], vocabulary_rows),
        )
        bundle.writestr("sentences.csv", _csv(["Audio", "Sentence", "Source"], sentence_rows))
        for snippet in sorted(media_dir.iterdir()):
            bundle.write(snippet, f"media/{snippet.name}")
    return archive
