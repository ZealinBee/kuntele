"""The transcript editor: change one sentence, or merge and split sentences.

Every endpoint returns the whole clip, so the client can simply replace what
it has; merges and splits change several sentences at once.
"""

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlmodel import Session

from app.api.clips import ClipDetail, build_clip_detail, get_clip_or_404
from app.deps import CurrentUser, SessionDep
from app.models import Clip, Sentence, User
from app.services import transcript
from app.services.transcript import TranscriptEditError

router = APIRouter(prefix="/sentences", tags=["transcript"])


class SentenceUpdate(BaseModel):
    text: str | None = Field(default=None, max_length=2000)
    start_s: float | None = Field(default=None, ge=0)
    end_s: float | None = Field(default=None, ge=0)


class SplitRequest(BaseModel):
    # The index of the word that begins the second sentence.
    word_index: int = Field(ge=1)


def get_sentence_or_404(session: Session, user: User, sentence_id: int) -> tuple[Sentence, Clip]:
    sentence = session.get(Sentence, sentence_id)
    if sentence is None or sentence.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sentence not found")
    return sentence, get_clip_or_404(session, user, sentence.clip_id)


@router.patch("/{sentence_id}", response_model=ClipDetail)
def update_sentence(
    sentence_id: int, changes: SentenceUpdate, user: CurrentUser, session: SessionDep
) -> ClipDetail:
    sentence, clip = get_sentence_or_404(session, user, sentence_id)
    try:
        transcript.update_sentence(
            session, clip, sentence, changes.text, changes.start_s, changes.end_s
        )
    except TranscriptEditError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from error
    return build_clip_detail(session, clip)


@router.post("/{sentence_id}/merge-next", response_model=ClipDetail)
def merge_with_next(sentence_id: int, user: CurrentUser, session: SessionDep) -> ClipDetail:
    sentence, clip = get_sentence_or_404(session, user, sentence_id)
    try:
        transcript.merge_with_next(session, clip, sentence)
    except TranscriptEditError as error:
        raise HTTPException(status.HTTP_409_CONFLICT, str(error)) from error
    return build_clip_detail(session, clip)


@router.post("/{sentence_id}/split", response_model=ClipDetail)
def split_sentence(
    sentence_id: int, request: SplitRequest, user: CurrentUser, session: SessionDep
) -> ClipDetail:
    sentence, clip = get_sentence_or_404(session, user, sentence_id)
    try:
        transcript.split_sentence(session, clip, sentence, request.word_index)
    except TranscriptEditError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from error
    return build_clip_detail(session, clip)
