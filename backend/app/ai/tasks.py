"""What the app asks Claude: glosses, explanations and equivalence judgements.

Each function builds a prompt, asks for JSON in a fixed shape, and caches the
answer. Bump a task's VERSION when its prompt or schema changes, so old cached
answers are not reused.
"""

from typing import Any

from sqlmodel import Session

from app.ai.cache import cached
from app.ai.client import AIClient

_LEARNER = (
    "The user is an adult learner of Finnish at CEFR level B1, working towards B2 "
    "listening and preparing for the YKI intermediate test. Explanations are in English."
)

# --- Word gloss --------------------------------------------------------------

GLOSS_VERSION = 1

_GLOSS_SYSTEM = f"""You gloss single Finnish words for a language learner.
{_LEARNER}

You are given a sentence and one word from it. Explain that word as it is used in this
sentence:
- lemma: the dictionary form. For a colloquial form, give the standard dictionary form
  (for "oon", the lemma is "olla").
- gloss: the meaning in this sentence, in English, in at most six words. No full sentence.
- note: one short remark that helps a learner, at most twenty words: the grammatical form
  ("inessive singular", "past participle"), or that it is a spoken-language form and what
  the written form is. Use an empty string if there is nothing worth saying."""

_GLOSS_SCHEMA = {
    "type": "object",
    "properties": {
        "lemma": {"type": "string"},
        "gloss": {"type": "string"},
        "note": {"type": "string"},
    },
    "required": ["lemma", "gloss", "note"],
    "additionalProperties": False,
}


def gloss_word(session: Session, client: AIClient, word: str, sentence: str) -> dict[str, Any]:
    """A short English gloss of `word` as used in `sentence`."""
    inputs = {"word": word, "sentence": sentence}
    return cached(
        session,
        kind="gloss",
        model=client.model,
        version=GLOSS_VERSION,
        inputs=inputs,
        compute=lambda: client.complete_json(
            system=_GLOSS_SYSTEM,
            user=f"Sentence: {sentence}\nWord: {word}",
            schema=_GLOSS_SCHEMA,
        ),
    )


# --- "Why?" explanation of a dictation attempt -------------------------------

EXPLAIN_VERSION = 1

_EXPLAIN_SYSTEM = f"""You explain to a language learner why they misheard a Finnish sentence.
{_LEARNER}

You are given what was said (the transcript), what the learner wrote, and the words they
got wrong. Explain what is going on in the Finnish, so that they hear it next time. Be
concrete and brief; do not scold or praise.

Fill in these fields:
- written_finnish: the sentence in standard written Finnish (kirjakieli). If it is already
  written Finnish, repeat it unchanged.
- reductions: each spoken-language (puhekieli) reduction in the transcript, with its written
  form and a short note on the pattern (for example "final -i is dropped after -ks").
  An empty list if the sentence has none.
- endings: for each word the learner got wrong where the ending or form matters, say which
  form it is and what that ending means here ("kauppaan: illative, 'into the shop'; you wrote
  the inessive 'kaupassa', 'in the shop'"). Skip words that were simply misheard.
- listening_tip: one sentence on what to listen for, specific to these mistakes (a long vowel,
  a double consonant, an unstressed ending). An empty string if there is nothing specific.
- english: a natural English translation of the sentence."""

_EXPLAIN_SCHEMA = {
    "type": "object",
    "properties": {
        "written_finnish": {"type": "string"},
        "reductions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "spoken": {"type": "string"},
                    "written": {"type": "string"},
                    "note": {"type": "string"},
                },
                "required": ["spoken", "written", "note"],
                "additionalProperties": False,
            },
        },
        "endings": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "word": {"type": "string"},
                    "explanation": {"type": "string"},
                },
                "required": ["word", "explanation"],
                "additionalProperties": False,
            },
        },
        "listening_tip": {"type": "string"},
        "english": {"type": "string"},
    },
    "required": ["written_finnish", "reductions", "endings", "listening_tip", "english"],
    "additionalProperties": False,
}


def _describe_errors(words: list[dict[str, Any]]) -> str:
    lines = []
    for word in words:
        if word["kind"] != "error":
            continue
        kinds = ", ".join(word["categories"])
        said = word["expected"] or "(nothing)"
        wrote = word["actual"] or "(nothing)"
        lines.append(f"- said: {said} | wrote: {wrote} | {kinds}")
    return "\n".join(lines) or "(none)"


def explain_attempt(
    session: Session, client: AIClient, reference: str, answer: str, words: list[dict[str, Any]]
) -> dict[str, Any]:
    """Why the learner's answer differs from what was said."""
    errors = _describe_errors(words)
    return cached(
        session,
        kind="explain",
        model=client.model,
        version=EXPLAIN_VERSION,
        inputs={"reference": reference, "answer": answer, "errors": errors},
        compute=lambda: client.complete_json(
            system=_EXPLAIN_SYSTEM,
            user=f"Transcript: {reference}\nLearner wrote: {answer}\nWrong words:\n{errors}",
            schema=_EXPLAIN_SCHEMA,
            max_tokens=8000,
        ),
    )


# --- Spoken/written equivalence ----------------------------------------------

EQUIVALENCE_VERSION = 1

_EQUIVALENCE_SYSTEM = """You judge pairs of Finnish word forms.

Answer whether the two forms are the same word in the same grammatical form, differing only
in register: one is the spoken-language (puhekieli) variant and the other the written-language
(kirjakieli) variant.

Equivalent: "tota" / "tuota", "tehä" / "tehdä", "meiän" / "meidän", "lukee" / "lukea".
Not equivalent: a different case, number, person or tense ("talossa" / "talosta",
"menen" / "menet"), a different word, or a misspelling."""

_EQUIVALENCE_SCHEMA = {
    "type": "object",
    "properties": {"equivalent": {"type": "boolean"}},
    "required": ["equivalent"],
    "additionalProperties": False,
}


def judge_equivalent(session: Session, client: AIClient, first: str, second: str) -> bool:
    """Are two words spoken/written variants of the same form?"""
    # Order does not matter, so sort the pair to share one cache entry.
    pair = sorted([first, second])
    result = cached(
        session,
        kind="equivalence",
        model=client.model,
        version=EQUIVALENCE_VERSION,
        inputs={"pair": pair},
        compute=lambda: client.complete_json(
            system=_EQUIVALENCE_SYSTEM,
            user=f"First form: {pair[0]}\nSecond form: {pair[1]}",
            schema=_EQUIVALENCE_SCHEMA,
        ),
    )
    return bool(result.get("equivalent"))
