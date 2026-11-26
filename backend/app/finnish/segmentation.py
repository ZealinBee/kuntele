"""Group timestamped words into sentences.

A sentence ends at sentence-final punctuation or at a long pause. Finnish
writes ordinals and dates with a full stop ("16. tammikuuta") and uses many
dotted abbreviations ("esim.", "n."), so a full stop alone is not enough.
"""

from dataclasses import dataclass, field

from app.transcription.base import Word

# A pause this long between two words starts a new sentence.
PAUSE_SPLIT_SECONDS = 0.9
# ...unless the punctuation says the sentence carries on ("torstai, 26. <pause>
# marraskuuta"). Then only a much longer pause splits it.
PAUSE_SPLIT_SECONDS_MID_SENTENCE = 2.0
# Sentences longer than this are split even without punctuation, because a
# dictation exercise needs a length a person can hold in mind.
MAX_SENTENCE_WORDS = 28
MAX_SENTENCE_SECONDS = 14.0
# When forcing a split, leave at least this many words on each side.
MIN_FORCED_PART_WORDS = 4

# Abbreviations that are written with a full stop but do not end a sentence.
ABBREVIATIONS = frozenset(
    {
        "esim", "ns", "nk", "ks", "vrt", "mm", "ym", "yms", "tms", "jne", "ts", "eli",
        "n", "s", "v", "klo", "puh", "nro", "prof", "tri", "dos", "ins", "fil", "maist",
        "ma", "ti", "ke", "to", "pe", "la", "su", "huom", "ko", "ao", "em", "ed", "os",
        "p", "k", "t", "ap", "ip", "eaa", "jaa", "milj", "mrd", "tuh", "kpl", "alv", "oy",
    }
)  # fmt: skip

_CLOSERS = "\"'”’»)]"


@dataclass
class SentenceDraft:
    """A sentence found in the transcript, before it is saved."""

    words: list[Word] = field(default_factory=list)

    @property
    def text(self) -> str:
        return " ".join(word.text for word in self.words)

    @property
    def start(self) -> float:
        return self.words[0].start

    @property
    def end(self) -> float:
        return self.words[-1].end


def ends_sentence(word: str, next_word: str | None) -> bool:
    """Does the punctuation on `word` end a sentence?"""
    token = word.rstrip(_CLOSERS)
    if not token:
        return False
    if token.endswith(("!", "?", "…", "...")):
        return True
    if not token.endswith("."):
        return False

    core = token.rstrip(".").lstrip("\"'“‘«([").lower()
    next_core = (next_word or "").lstrip("\"'“‘«([")
    next_is_lower_or_digit = bool(next_core) and (next_core[0].islower() or next_core[0].isdigit())

    # "16. tammikuuta", "3. kerros": an ordinal, as long as the sentence continues.
    if core.isdigit() and next_is_lower_or_digit:
        return False
    # "esim. näin": an abbreviation, as long as the sentence continues.
    if core in ABBREVIATIONS and next_is_lower_or_digit:
        return False
    # "J. K. Paasikivi": an initial.
    return not (len(core) == 1 and core.isalpha() and word[0].isupper() and next_core)


def _continues(word: str, next_word: str) -> bool:
    """Does the punctuation on `word` show that the sentence carries on?

    True after a comma, or after a full stop that did not end the sentence (an
    ordinal or abbreviation), when the next word is not capitalized.
    """
    token = word.rstrip(_CLOSERS)
    next_core = next_word.lstrip("\"'“‘«([")
    if not next_core or next_core[0].isupper():
        return False
    return token.endswith((",", ";", ":", "."))


def _forced_split_index(words: list[Word]) -> int:
    """Where to cut an overlong run of words: the index that starts the second part.

    A comma is the most natural place; failing that, the longest pause.
    """
    candidates = range(MIN_FORCED_PART_WORDS, len(words) - MIN_FORCED_PART_WORDS + 1)
    if not candidates:
        return len(words)

    def pause_before(index: int) -> float:
        return words[index].start - words[index - 1].end

    after_comma = [
        index
        for index in candidates
        if words[index - 1].text.rstrip(_CLOSERS).endswith((",", ";", ":"))
    ]
    pool = after_comma or list(candidates)
    return max(pool, key=pause_before)


def _is_too_long(words: list[Word]) -> bool:
    return len(words) > MAX_SENTENCE_WORDS or words[-1].end - words[0].start > MAX_SENTENCE_SECONDS


def _split_overlong(words: list[Word]) -> list[list[Word]]:
    if not _is_too_long(words):
        return [words]
    index = _forced_split_index(words)
    if index >= len(words):
        return [words]
    return _split_overlong(words[:index]) + _split_overlong(words[index:])


def segment_sentences(words: list[Word]) -> list[SentenceDraft]:
    """Split a flat list of timestamped words into sentences."""
    runs: list[list[Word]] = []
    current: list[Word] = []
    for index, word in enumerate(words):
        current.append(word)
        following = words[index + 1] if index + 1 < len(words) else None
        if following is None:
            break
        ends_here = ends_sentence(word.text, following.text)
        threshold = (
            PAUSE_SPLIT_SECONDS_MID_SENTENCE
            if not ends_here and _continues(word.text, following.text)
            else PAUSE_SPLIT_SECONDS
        )
        if ends_here or following.start - word.end >= threshold:
            runs.append(current)
            current = []
    if current:
        runs.append(current)

    return [SentenceDraft(words=part) for run in runs for part in _split_overlong(run)]


def words_per_minute(sentences: list[SentenceDraft]) -> float | None:
    """Speech rate over the time actually spent speaking.

    Pauses between sentences are left out, so music or silence in a clip does
    not make the speaker look slower than they are.
    """
    spoken_seconds = sum(sentence.end - sentence.start for sentence in sentences)
    word_count = sum(len(sentence.words) for sentence in sentences)
    if spoken_seconds <= 0 or word_count == 0:
        return None
    return round(word_count / (spoken_seconds / 60), 1)
