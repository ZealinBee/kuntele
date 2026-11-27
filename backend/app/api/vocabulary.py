"""Looking words up in a transcript, and the saved vocabulary."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlmodel import Session, col, or_, select

from app.ai import tasks
from app.ai.client import AIError
from app.api.sentences import get_sentence_or_404
from app.deps import AIClientDep, CurrentUser, LemmatizerDep, SessionDep
from app.finnish.normalize import normalize_word
from app.models import Clip, Sentence, User, VocabItem

router = APIRouter(tags=["vocabulary"])


# --- Looking a word up -------------------------------------------------------


class WordLookup(BaseModel):
    # The word as it appears in the transcript, without surrounding punctuation.
    word: str
    # Dictionary forms from Voikko. Empty when Voikko is not installed.
    lemmas: list[str]
    # The best single dictionary form: Voikko's if unambiguous, else Claude's.
    lemma: str | None
    gloss: str | None
    note: str | None
    # False when no Anthropic API key is configured.
    ai_available: bool
    # Why there is no gloss, when asking Claude failed.
    error: str | None
    # Set when this word of this sentence is already in the vocabulary.
    saved_id: int | None


def _words_of(sentence: Sentence) -> list[str]:
    """The sentence's words in order, as a word index refers to them.

    Normally these are the timestamped words. A sentence without word timings
    falls back to the words of its text, which have the same positions.
    """
    return [word["text"] for word in sentence.words] or sentence.text.split()


def _clean_word(surface: str) -> str:
    return surface.strip(".,!?;:…\"'“”‘’«»()[]–—")


@router.get("/sentences/{sentence_id}/words/{word_index}", response_model=WordLookup)
def look_up_word(
    sentence_id: int,
    word_index: int,
    user: CurrentUser,
    session: SessionDep,
    ai: AIClientDep,
    lemmatizer: LemmatizerDep,
) -> WordLookup:
    """Dictionary form and a short gloss for one word of a sentence."""
    sentence, _clip = get_sentence_or_404(session, user, sentence_id)
    words = _words_of(sentence)
    if not 0 <= word_index < len(words):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Word not found")
    word = _clean_word(words[word_index])

    lemmas = sorted(lemmatizer.lemmas(normalize_word(word))) if lemmatizer else []
    gloss = note = error = None
    ai_lemma = None
    if ai is not None:
        try:
            answer = tasks.gloss_word(session, ai, word, sentence.text)
            gloss, note, ai_lemma = answer["gloss"], answer["note"] or None, answer["lemma"]
        except AIError as failure:
            error = str(failure)

    saved = session.exec(
        select(VocabItem).where(
            VocabItem.user_id == user.id,
            VocabItem.sentence_id == sentence.id,
            VocabItem.surface == word,
        )
    ).first()

    return WordLookup(
        word=word,
        lemmas=lemmas,
        # Voikko is authoritative when it gives one answer; Claude knows the context
        # when a form is ambiguous or colloquial.
        lemma=lemmas[0] if len(lemmas) == 1 else (ai_lemma or (lemmas[0] if lemmas else None)),
        gloss=gloss,
        note=note,
        ai_available=ai is not None,
        error=error,
        saved_id=saved.id if saved else None,
    )


# --- Saved vocabulary --------------------------------------------------------


class VocabCreate(BaseModel):
    sentence_id: int
    word_index: int = Field(ge=0)
    lemma: str | None = Field(default=None, max_length=100)
    gloss: str | None = Field(default=None, max_length=300)


class VocabUpdate(BaseModel):
    lemma: str | None = Field(default=None, max_length=100)
    gloss: str | None = Field(default=None, max_length=300)


class VocabRead(BaseModel):
    id: int
    surface: str
    lemma: str | None
    gloss: str | None
    # The sentence the word was saved from, and where to hear it.
    context_text: str
    context_start_s: float | None
    context_end_s: float | None
    clip_id: int | None
    clip_title: str | None
    sentence_id: int | None
    created_at: datetime


def _to_read(item: VocabItem, clip_title: str | None) -> VocabRead:
    return VocabRead(**item.model_dump(), clip_title=clip_title)


def get_vocab_or_404(session: Session, user: User, item_id: int) -> VocabItem:
    item = session.get(VocabItem, item_id)
    if item is None or item.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Word not found")
    return item


@router.post("/vocab", response_model=VocabRead, status_code=status.HTTP_201_CREATED)
def save_word(request: VocabCreate, user: CurrentUser, session: SessionDep) -> VocabRead:
    sentence, clip = get_sentence_or_404(session, user, request.sentence_id)
    words = _words_of(sentence)
    if request.word_index >= len(words):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Word not found")
    surface = _clean_word(words[request.word_index])

    # Saving the same word from the same sentence twice returns the first entry.
    existing = session.exec(
        select(VocabItem).where(
            VocabItem.user_id == user.id,
            VocabItem.sentence_id == sentence.id,
            VocabItem.surface == surface,
        )
    ).first()
    if existing is not None:
        return _to_read(existing, clip.title)

    item = VocabItem(
        user_id=user.id,
        surface=surface,
        lemma=(request.lemma or "").strip() or None,
        gloss=(request.gloss or "").strip() or None,
        sentence_id=sentence.id,
        clip_id=clip.id,
        # A snapshot, so the entry and its audio survive later transcript edits.
        context_text=sentence.text,
        context_start_s=sentence.start_s,
        context_end_s=sentence.end_s,
    )
    session.add(item)
    session.commit()
    session.refresh(item)
    return _to_read(item, clip.title)


@router.get("/vocab", response_model=list[VocabRead])
def list_vocabulary(
    user: CurrentUser,
    session: SessionDep,
    q: Annotated[str | None, Query(description="Search words, lemmas and glosses")] = None,
) -> list[VocabRead]:
    query = (
        select(VocabItem, Clip.title)
        .join(Clip, col(Clip.id) == col(VocabItem.clip_id), isouter=True)
        .where(VocabItem.user_id == user.id)
    )
    if q and q.strip():
        term = q.strip()
        query = query.where(
            or_(
                col(VocabItem.surface).icontains(term, autoescape=True),
                col(VocabItem.lemma).icontains(term, autoescape=True),
                col(VocabItem.gloss).icontains(term, autoescape=True),
            )
        )
    rows = session.exec(query.order_by(col(VocabItem.created_at).desc(), col(VocabItem.id).desc()))
    return [_to_read(item, clip_title) for item, clip_title in rows.all()]


@router.patch("/vocab/{item_id}", response_model=VocabRead)
def update_word(
    item_id: int, changes: VocabUpdate, user: CurrentUser, session: SessionDep
) -> VocabRead:
    item = get_vocab_or_404(session, user, item_id)
    for name, value in changes.model_dump(exclude_unset=True).items():
        setattr(item, name, (value or "").strip() or None)
    session.add(item)
    session.commit()
    session.refresh(item)
    clip = session.get(Clip, item.clip_id) if item.clip_id else None
    return _to_read(item, clip.title if clip else None)


@router.delete("/vocab/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_word(item_id: int, user: CurrentUser, session: SessionDep) -> None:
    session.delete(get_vocab_or_404(session, user, item_id))
    session.commit()
