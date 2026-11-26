"""Line up the words of a dictation answer with the words of the transcript.

Word-level alignment (Needleman-Wunsch) decides which answer word belongs to
which transcript word; a character-level diff then shows what differs inside
a mismatched pair.
"""

from dataclasses import dataclass
from difflib import SequenceMatcher

from app.finnish.puhekieli import are_equivalent

# Cost of leaving a word unmatched (a missing or an extra word).
GAP_COST = 0.7
# Pairing two different words costs between these, depending on how alike they are.
MIN_SUBSTITUTION_COST = 0.2
MAX_SUBSTITUTION_COST = 1.0
# Pairing spoken/written variants of the same word is almost as good as a match.
EQUIVALENT_COST = 0.05


@dataclass(frozen=True)
class AlignedPair:
    """One step of the alignment.

    Both indexes set: the two words are paired (equal or not).
    Only `reference`: the word is missing from the answer.
    Only `answer`: the answer has an extra word.
    """

    reference: int | None
    answer: int | None


def similarity(first: str, second: str) -> float:
    """How alike two words are, from 0.0 (nothing in common) to 1.0 (identical)."""
    return SequenceMatcher(a=first, b=second, autojunk=False).ratio()


def _pair_cost(reference: str, answer: str) -> float:
    if reference == answer:
        return 0.0
    if are_equivalent(reference, answer):
        return EQUIVALENT_COST
    spread = MAX_SUBSTITUTION_COST - MIN_SUBSTITUTION_COST
    return MIN_SUBSTITUTION_COST + spread * (1.0 - similarity(reference, answer))


def align_words(reference: list[str], answer: list[str]) -> list[AlignedPair]:
    """Find the cheapest way to turn `answer` into `reference`, word by word."""
    rows, columns = len(reference) + 1, len(answer) + 1

    # cost[i][j]: cheapest alignment of the first i reference words with the
    # first j answer words.
    cost = [[0.0] * columns for _ in range(rows)]
    for i in range(1, rows):
        cost[i][0] = i * GAP_COST
    for j in range(1, columns):
        cost[0][j] = j * GAP_COST
    for i in range(1, rows):
        for j in range(1, columns):
            cost[i][j] = min(
                cost[i - 1][j - 1] + _pair_cost(reference[i - 1], answer[j - 1]),
                cost[i - 1][j] + GAP_COST,
                cost[i][j - 1] + GAP_COST,
            )

    # Walk back from the end to recover the steps taken.
    pairs: list[AlignedPair] = []
    i, j = len(reference), len(answer)
    while i > 0 or j > 0:
        if (
            i > 0
            and j > 0
            and _close(cost[i][j], cost[i - 1][j - 1] + _pair_cost(reference[i - 1], answer[j - 1]))
        ):
            pairs.append(AlignedPair(reference=i - 1, answer=j - 1))
            i, j = i - 1, j - 1
        elif i > 0 and _close(cost[i][j], cost[i - 1][j] + GAP_COST):
            pairs.append(AlignedPair(reference=i - 1, answer=None))
            i -= 1
        else:
            pairs.append(AlignedPair(reference=None, answer=j - 1))
            j -= 1
    pairs.reverse()
    return pairs


def _close(first: float, second: float) -> bool:
    return abs(first - second) < 1e-9


# A piece of a word and whether it is the same in both words.
Segment = tuple[str, bool]


def diff_characters(expected: str, actual: str) -> tuple[list[Segment], list[Segment]]:
    """Split two words into the parts they share and the parts that differ.

    diff_characters("kauppaan", "kaupan") ->
        ([("kaup", True), ("p", False), ("a", True), ("a", False), ("n", True)],
         [("kaup", True), ("a", True), ("n", True)])
    """
    expected_segments: list[Segment] = []
    actual_segments: list[Segment] = []
    matcher = SequenceMatcher(a=expected, b=actual, autojunk=False)
    for operation, e_from, e_to, a_from, a_to in matcher.get_opcodes():
        same = operation == "equal"
        if e_to > e_from:
            expected_segments.append((expected[e_from:e_to], same))
        if a_to > a_from:
            actual_segments.append((actual[a_from:a_to], same))
    return expected_segments, actual_segments
