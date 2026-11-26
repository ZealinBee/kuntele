"""Editing a transcript: fix text, nudge boundaries, merge and split sentences."""

from sqlmodel import Session, col, select

from app.finnish.realign import realign_words
from app.models import Clip, ReviewCard, Sentence, SentenceFlag
from app.models.base import utcnow

# A sentence shorter than this cannot be played meaningfully.
MIN_SENTENCE_SECONDS = 0.1


class TranscriptEditError(Exception):
    """The requested edit is not possible; the message says why."""


def clip_sentences(session: Session, clip_id: int) -> list[Sentence]:
    return list(
        session.exec(
            select(Sentence).where(Sentence.clip_id == clip_id).order_by(col(Sentence.position))
        ).all()
    )


def _text_of(words: list[dict]) -> str:
    return " ".join(word["text"] for word in words)


def _clamp_words(words: list[dict], start: float, end: float) -> list[dict]:
    """Keep every word's times inside the sentence's boundaries."""
    return [
        {
            **word,
            "start": min(max(word["start"], start), end),
            "end": min(max(word["end"], start), end),
        }
        for word in words
    ]


def _reset_review_card(session: Session, sentence_id: int) -> None:
    """A sentence whose content changed is, for review purposes, a new sentence."""
    card = session.exec(select(ReviewCard).where(ReviewCard.sentence_id == sentence_id)).first()
    if card is not None:
        card.scheduler_state = {}
        card.due = utcnow()
        card.reps = 0
        card.lapses = 0
        session.add(card)


def _after_edit(session: Session, clip: Clip) -> None:
    """Renumber positions and refresh the clip's speech rate, then save."""
    session.flush()
    sentences = clip_sentences(session, clip.id)
    for position, sentence in enumerate(sentences):
        if sentence.position != position:
            sentence.position = position
            session.add(sentence)

    spoken_seconds = sum(sentence.end_s - sentence.start_s for sentence in sentences)
    word_count = sum(len(sentence.words) for sentence in sentences)
    clip.words_per_minute = (
        round(word_count / (spoken_seconds / 60), 1) if spoken_seconds > 0 and word_count else None
    )
    clip.updated_at = utcnow()
    session.add(clip)
    session.commit()


def update_sentence(
    session: Session,
    clip: Clip,
    sentence: Sentence,
    text: str | None = None,
    start_s: float | None = None,
    end_s: float | None = None,
) -> None:
    """Correct a sentence's text and/or move its boundaries."""
    start = sentence.start_s if start_s is None else start_s
    end = sentence.end_s if end_s is None else end_s
    duration = clip.duration_s or end
    start = max(0.0, start)
    end = min(end, duration)
    if end - start < MIN_SENTENCE_SECONDS:
        raise TranscriptEditError("A sentence must be at least a tenth of a second long.")

    words = sentence.words
    if text is not None:
        cleaned = " ".join(text.split())
        if not cleaned:
            raise TranscriptEditError(
                "A sentence cannot be empty. Merge it with a neighbour instead."
            )
        if cleaned != sentence.text:
            words = realign_words(words, cleaned, sentence.start_s, sentence.end_s)
            sentence.text = cleaned
            sentence.edited = True
            _reset_review_card(session, sentence.id)

    if (start, end) != (sentence.start_s, sentence.end_s):
        sentence.edited = True
    sentence.start_s = round(start, 3)
    sentence.end_s = round(end, 3)
    sentence.words = _clamp_words(words, sentence.start_s, sentence.end_s)
    sentence.updated_at = utcnow()
    session.add(sentence)
    _after_edit(session, clip)


def merge_with_next(session: Session, clip: Clip, sentence: Sentence) -> None:
    """Join a sentence with the one after it. The first sentence survives."""
    following = session.exec(
        select(Sentence)
        .where(Sentence.clip_id == clip.id, Sentence.position > sentence.position)
        .order_by(col(Sentence.position))
    ).first()
    if following is None:
        raise TranscriptEditError("This is the last sentence; there is nothing to merge it with.")

    sentence.words = [*sentence.words, *following.words]
    sentence.text = f"{sentence.text} {following.text}".strip()
    sentence.original_text = f"{sentence.original_text} {following.original_text}".strip()
    sentence.end_s = max(sentence.end_s, following.end_s)
    sentence.edited = True
    sentence.updated_at = utcnow()
    session.add(sentence)

    # A "hard" flag on the second sentence carries over to the merged one,
    # unless the merged one is already flagged in that session.
    already_flagged = set(
        session.exec(
            select(SentenceFlag.session_id).where(SentenceFlag.sentence_id == sentence.id)
        ).all()
    )
    for flag in session.exec(
        select(SentenceFlag).where(SentenceFlag.sentence_id == following.id)
    ).all():
        if flag.session_id in already_flagged:
            session.delete(flag)
        else:
            flag.sentence_id = sentence.id
            session.add(flag)
    session.flush()

    _reset_review_card(session, sentence.id)
    # Deleting the second sentence also deletes its review card (ON DELETE CASCADE).
    session.delete(following)
    _after_edit(session, clip)


def split_sentence(session: Session, clip: Clip, sentence: Sentence, word_index: int) -> None:
    """Split a sentence in two; `word_index` is the first word of the second part."""
    words = sentence.words
    if not 1 <= word_index < len(words):
        raise TranscriptEditError("A sentence can only be split between two of its words.")

    first, second = words[:word_index], words[word_index:]
    old_end = sentence.end_s

    # Make room: everything after this sentence moves down by one.
    for later in session.exec(
        select(Sentence).where(Sentence.clip_id == clip.id, Sentence.position > sentence.position)
    ).all():
        later.position += 1
        session.add(later)

    sentence.words = first
    sentence.text = _text_of(first)
    sentence.end_s = max(first[-1]["end"], sentence.start_s + MIN_SENTENCE_SECONDS)
    sentence.edited = True
    sentence.updated_at = utcnow()
    session.add(sentence)

    second_text = _text_of(second)
    session.add(
        Sentence(
            user_id=sentence.user_id,
            clip_id=clip.id,
            position=sentence.position + 1,
            start_s=min(second[0]["start"], old_end - MIN_SENTENCE_SECONDS),
            end_s=old_end,
            text=second_text,
            original_text=second_text,
            words=second,
            edited=True,
        )
    )
    _reset_review_card(session, sentence.id)
    _after_edit(session, clip)
