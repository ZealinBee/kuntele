"""Turn a sentence into comparable words.

Dictation answers are compared word by word, ignoring case and punctuation.
Each token keeps its original spelling for display.
"""

import re
import unicodedata
from dataclasses import dataclass

# Characters that can sit inside a Finnish word: "EU:n", "vaa'an", "linja-auto".
_INNER_PUNCTUATION = ":'-"

# Typographic variants that should compare equal to the plain character.
_TRANSLATION = str.maketrans(
    {
        "’": "'",
        "‘": "'",
        "´": "'",
        "`": "'",
        "–": "-",
        "—": "-",
        "‑": "-",
        " ": " ",
    }
)

_EDGE_PUNCTUATION = re.compile(r"^[^\w]+|[^\w]+$", re.UNICODE)


@dataclass(frozen=True)
class Token:
    """One word of a sentence."""

    # As written, e.g. "Kauppaan,".
    surface: str
    # For comparing, e.g. "kauppaan".
    norm: str
    # Position among the space-separated words of the text, counting ones that
    # are only punctuation. It lets a result point back at the word in the transcript.
    index: int = 0


def normalize_word(word: str) -> str:
    """Lowercase a word and strip the punctuation around it."""
    cleaned = unicodedata.normalize("NFC", word).translate(_TRANSLATION).lower()
    cleaned = _EDGE_PUNCTUATION.sub("", cleaned)
    # Punctuation is only kept between letters ("eu:n"), never doubled or dangling.
    return "".join(
        char
        for index, char in enumerate(cleaned)
        if char.isalnum()
        or (
            char in _INNER_PUNCTUATION
            and 0 < index < len(cleaned) - 1
            and cleaned[index - 1].isalnum()
            and cleaned[index + 1].isalnum()
        )
    )


def tokenize(text: str) -> list[Token]:
    """Split text into words, dropping anything that is only punctuation."""
    tokens = []
    pieces = unicodedata.normalize("NFC", text).translate(_TRANSLATION).split()
    for index, surface in enumerate(pieces):
        norm = normalize_word(surface)
        if norm:
            tokens.append(Token(surface=surface, norm=norm, index=index))
    return tokens
