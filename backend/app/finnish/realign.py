"""Keep word timestamps when a sentence's text is edited by hand.

Whisper gives every word a start and end time. When I correct the text, the
words that did not change must keep their times (karaoke highlighting and
sentence playback depend on them), and new or changed words need sensible ones.
"""

import re
from difflib import SequenceMatcher
from typing import Any

WordDict = dict[str, Any]

_NOT_WORD_CHARS = re.compile(r"[^\w]+", re.UNICODE)


def _key(token: str) -> str:
    """What two tokens are compared by: lowercase, without punctuation."""
    return _NOT_WORD_CHARS.sub("", token.lower())


def _spread(tokens: list[str], start: float, end: float) -> list[WordDict]:
    """Give `tokens` times across [start, end], in proportion to their length."""
    total = sum(len(token) for token in tokens) or 1
    span = max(end - start, 0.0)
    words: list[WordDict] = []
    cursor = start
    for token in tokens:
        share = span * len(token) / total
        words.append(
            {
                "text": token,
                "start": round(cursor, 3),
                "end": round(cursor + share, 3),
                "prob": None,
            }
        )
        cursor += share
    return words


def realign_words(
    old_words: list[WordDict], new_text: str, sentence_start: float, sentence_end: float
) -> list[WordDict]:
    """Return timestamped words for `new_text`, reusing timings from `old_words`."""
    tokens = new_text.split()
    if not tokens:
        return []
    if not old_words:
        return _spread(tokens, sentence_start, sentence_end)

    matcher = SequenceMatcher(
        a=[_key(word["text"]) for word in old_words],
        b=[_key(token) for token in tokens],
        autojunk=False,
    )

    # Each block pairs a run of old words with the run of new tokens replacing it.
    blocks: list[tuple[list[WordDict], list[str]]] = []
    for operation, old_from, old_to, new_from, new_to in matcher.get_opcodes():
        old_run = old_words[old_from:old_to]
        new_run = tokens[new_from:new_to]
        if operation == "equal":
            # Unchanged words: one block each, so each keeps exactly its own timing.
            blocks.extend(([old], [new]) for old, new in zip(old_run, new_run, strict=True))
        elif operation == "insert" and blocks:
            # Added words have no time of their own: they share the previous word's.
            previous_old, previous_new = blocks[-1]
            blocks[-1] = (previous_old, previous_new + new_run)
        else:
            blocks.append((old_run, new_run))

    # Words added at the very start share the time of the first old word.
    if len(blocks) > 1 and not blocks[0][0]:
        added, (next_old, next_new) = blocks[0][1], blocks[1]
        blocks[:2] = [(next_old, added + next_new)]

    result: list[WordDict] = []
    for old_run, new_run in blocks:
        if not new_run:
            continue  # deleted words
        if len(old_run) == len(new_run):
            result.extend({**old, "text": new} for old, new in zip(old_run, new_run, strict=True))
        elif old_run:
            result.extend(_spread(new_run, old_run[0]["start"], old_run[-1]["end"]))
        else:
            result.extend(_spread(new_run, sentence_start, sentence_end))
    return result
