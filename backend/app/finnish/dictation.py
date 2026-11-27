"""Check a dictation answer against the transcript, the Finnish-aware way.

`check_dictation` aligns the two word by word and gives every word a verdict:

- correct
- equivalent: not the same letters, but not a listening error either
  (a spoken/written variant, a number written differently, a compound
  written apart)
- error, with one or more categories saying what kind of mistake it is

The rules here need nothing but the two strings. Two optional helpers make
them sharper when available: a lemmatizer (Voikko) to recognize a wrong
ending exactly, and a judge (Claude) for spoken/written variants that the
built-in table does not know.
"""

import re
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from itertools import combinations

from app.finnish.align import AlignedPair, Segment, align_words, diff_characters
from app.finnish.normalize import Token, tokenize
from app.finnish.numbers import number_value
from app.finnish.puhekieli import VOWELS, are_equivalent, are_equivalent_phrases
from app.models.enums import ErrorCategory

# Returns the dictionary forms (lemmas) a word can have.
Lemmatizer = Callable[[str], set[str]]
# Says whether `answer` is a spoken/written variant of `reference`.
EquivalenceJudge = Callable[[str, str], bool]

CORRECT = "correct"
EQUIVALENT = "equivalent"
ERROR = "error"

# Why two different spellings were accepted.
NOTE_REGISTER = "spoken_or_written_form"
NOTE_NUMBER = "number_written_differently"
NOTE_SPACING = "written_together_or_apart"


@dataclass
class WordResult:
    """The verdict on one aligned position."""

    kind: str
    # As written in the transcript; None for an extra word.
    expected: str | None = None
    # As written in the answer; None for a missing word.
    actual: str | None = None
    categories: list[str] = field(default_factory=list)
    # For "equivalent": which kind of equivalence (one of the NOTE_ constants).
    note: str | None = None
    # For mismatched pairs: both words cut into same/different pieces.
    expected_segments: list[Segment] = field(default_factory=list)
    actual_segments: list[Segment] = field(default_factory=list)
    # Position of the (first) transcript word, for linking errors to audio.
    reference_index: int | None = None


@dataclass
class DictationResult:
    words: list[WordResult]
    # Share of the transcript's words that were right, from 0.0 to 1.0.
    accuracy: float
    reference_word_count: int

    @property
    def errors(self) -> list[WordResult]:
        return [word for word in self.words if word.kind == ERROR]

    def to_json(self) -> list[dict]:
        return [asdict(word) for word in self.words]


# --- Folding: reducing a word to compare "apart from one kind of difference" ---

_REPEATED_VOWEL = re.compile(f"([{VOWELS}])\\1+")
_REPEATED_CONSONANT = re.compile(f"([^{VOWELS}\\W\\d_])\\1+")
_UMLAUTS = str.maketrans({"ä": "a", "ö": "o"})

_FOLDS: dict[str, Callable[[str], str]] = {
    ErrorCategory.VOWEL_LENGTH: lambda word: _REPEATED_VOWEL.sub(r"\1", word),
    ErrorCategory.CONSONANT_LENGTH: lambda word: _REPEATED_CONSONANT.sub(r"\1", word),
    ErrorCategory.UMLAUT: lambda word: word.translate(_UMLAUTS),
}


def _spelling_categories(reference: str, answer: str) -> list[str]:
    """Which of vowel length, consonant length and ä/ö explain the difference?

    Returns the smallest set of these that makes the two words equal, or an
    empty list if even all three together do not.
    """
    names = list(_FOLDS)
    for size in range(1, len(names) + 1):
        for chosen in combinations(names, size):
            folded_reference, folded_answer = reference, answer
            for name in chosen:
                folded_reference = _FOLDS[name](folded_reference)
                folded_answer = _FOLDS[name](folded_answer)
            if folded_reference == folded_answer:
                return list(chosen)
    return []


def _fold_lengths(word: str) -> str:
    folded = _FOLDS[ErrorCategory.VOWEL_LENGTH](word)
    return _FOLDS[ErrorCategory.CONSONANT_LENGTH](folded)


def _shares_stem(reference: str, answer: str) -> bool:
    """A guess at "same word, different ending", for when Voikko is unavailable.

    The two words must begin alike. Letter doubling is ignored first, because
    the stem itself often changes that way ("kaupassa" / "kauppaan").
    """
    first, second = _fold_lengths(reference), _fold_lengths(answer)
    shorter = min(len(reference), len(answer))
    shared = 0
    for a, b in zip(first, second, strict=False):
        if a != b:
            break
        shared += 1
    # Long words must share four letters; short ones all but the last.
    needed = 4 if shorter > 4 else max(2, shorter - 1)
    return shared >= needed


def classify_pair(
    reference: str,
    answer: str,
    lemmatize: Lemmatizer | None = None,
    judge_equivalent: EquivalenceJudge | None = None,
) -> tuple[str, list[str], str | None]:
    """Judge two different normalized words. Returns (kind, categories, note)."""
    # Numbers: "26" and "kaksikymmentäkuusi" are the same; "26" and "27" are not.
    reference_number, answer_number = number_value(reference), number_value(answer)
    if reference_number is not None and answer_number is not None:
        if reference_number == answer_number:
            # "2" / "kaksi" is a matter of notation; "kaks" / "kaksi" of register.
            in_digits = reference.isdigit() or answer.isdigit()
            return EQUIVALENT, [], NOTE_NUMBER if in_digits else NOTE_REGISTER
        return ERROR, [ErrorCategory.NUMBER], None
    if reference.isdigit() or answer.isdigit():
        return ERROR, [ErrorCategory.NUMBER], None

    if are_equivalent(reference, answer):
        return EQUIVALENT, [], NOTE_REGISTER

    # With real lemmas: two forms of the same word differ in their ending, even
    # when the difference also looks like a length slip ("kauppaan" / "kaupan").
    same_lemma = lemmatize is not None and bool(lemmatize(reference) & lemmatize(answer))
    if same_lemma:
        return ERROR, [ErrorCategory.WRONG_ENDING], None

    spelling = _spelling_categories(reference, answer)
    if spelling:
        return ERROR, spelling, None

    # The built-in table is small; ask the judge before calling it an error.
    if judge_equivalent is not None and judge_equivalent(reference, answer):
        return EQUIVALENT, [], NOTE_REGISTER

    # Without a lemmatizer, fall back to comparing how the words begin.
    if lemmatize is None and _shares_stem(reference, answer):
        return ERROR, [ErrorCategory.WRONG_ENDING], None
    return ERROR, [ErrorCategory.WRONG_WORD], None


def _display_segments(token: Token, segments: list[Segment]) -> list[Segment]:
    """Show the diff with the word's own capital letters where possible."""
    core = token.surface.strip(".,!?;:…\"'“”‘’«»()[]–—-")
    if len(core) != len(token.norm):
        return segments
    shown: list[Segment] = []
    position = 0
    for text, same in segments:
        shown.append((core[position : position + len(text)], same))
        position += len(text)
    return shown


def _join_surfaces(tokens: list[Token]) -> str:
    return " ".join(token.surface for token in tokens)


def _merge_phrases(
    pairs: list[AlignedPair], reference: list[Token], answer: list[Token]
) -> list[tuple[list[int], list[int]]]:
    """Group alignment steps so "niinku" can stand against "niin kuin".

    Returns blocks of (reference indexes, answer indexes). Most blocks hold one
    step; two neighbouring non-matching steps are merged into one block when
    their words, taken together, are equivalent phrases.
    """
    blocks: list[tuple[list[int], list[int]]] = []
    position = 0
    while position < len(pairs):
        window = pairs[position : position + 2]
        reference_indexes = [pair.reference for pair in window if pair.reference is not None]
        answer_indexes = [pair.answer for pair in window if pair.answer is not None]
        uneven = (
            len(window) == 2
            and reference_indexes
            and answer_indexes
            and len(reference_indexes) != len(answer_indexes)
        )
        if uneven and are_equivalent_phrases(
            [reference[index].norm for index in reference_indexes],
            [answer[index].norm for index in answer_indexes],
        ):
            blocks.append((reference_indexes, answer_indexes))
            position += 2
            continue
        pair = pairs[position]
        blocks.append(
            (
                [] if pair.reference is None else [pair.reference],
                [] if pair.answer is None else [pair.answer],
            )
        )
        position += 1
    return blocks


def check_dictation(
    reference_text: str,
    answer_text: str,
    lemmatize: Lemmatizer | None = None,
    judge_equivalent: EquivalenceJudge | None = None,
) -> DictationResult:
    """Compare a dictation answer with the transcript."""
    reference, answer = tokenize(reference_text), tokenize(answer_text)
    pairs = align_words([token.norm for token in reference], [token.norm for token in answer])

    words: list[WordResult] = []
    for reference_indexes, answer_indexes in _merge_phrases(pairs, reference, answer):
        expected = [reference[index] for index in reference_indexes]
        actual = [answer[index] for index in answer_indexes]
        # Where the (first) word sits in the transcript, for lookups and audio.
        first_index = reference[reference_indexes[0]].index if reference_indexes else None

        if not actual:
            words.append(
                WordResult(
                    kind=ERROR,
                    expected=expected[0].surface,
                    categories=[ErrorCategory.MISSING_WORD],
                    reference_index=first_index,
                )
            )
        elif not expected:
            words.append(
                WordResult(
                    kind=ERROR, actual=actual[0].surface, categories=[ErrorCategory.EXTRA_WORD]
                )
            )
        elif len(expected) != len(actual):
            # A merged phrase: equivalent by construction.
            is_spacing = "".join(token.norm for token in expected).replace("-", "") == "".join(
                token.norm for token in actual
            ).replace("-", "")
            words.append(
                WordResult(
                    kind=EQUIVALENT,
                    expected=_join_surfaces(expected),
                    actual=_join_surfaces(actual),
                    note=NOTE_SPACING if is_spacing else NOTE_REGISTER,
                    reference_index=first_index,
                )
            )
        elif expected[0].norm == actual[0].norm:
            words.append(
                WordResult(
                    kind=CORRECT,
                    expected=expected[0].surface,
                    actual=actual[0].surface,
                    reference_index=first_index,
                )
            )
        else:
            kind, categories, note = classify_pair(
                expected[0].norm, actual[0].norm, lemmatize, judge_equivalent
            )
            expected_segments, actual_segments = diff_characters(expected[0].norm, actual[0].norm)
            words.append(
                WordResult(
                    kind=kind,
                    expected=expected[0].surface,
                    actual=actual[0].surface,
                    categories=categories,
                    note=note,
                    expected_segments=_display_segments(expected[0], expected_segments),
                    actual_segments=_display_segments(actual[0], actual_segments),
                    reference_index=first_index,
                )
            )

    return DictationResult(
        words=words,
        accuracy=_accuracy(words, len(reference)),
        reference_word_count=len(reference),
    )


def _accuracy(words: list[WordResult], reference_count: int) -> float:
    """Right words over all words, where an extra word also counts against me."""
    extra = sum(1 for word in words if word.expected is None)
    total = reference_count + extra
    if total == 0:
        return 1.0
    right = sum(
        len(word.expected.split())
        for word in words
        if word.kind in (CORRECT, EQUIVALENT) and word.expected
    )
    return round(right / total, 4)
