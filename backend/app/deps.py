"""FastAPI dependencies shared by the routers."""

from typing import Annotated

from fastapi import Depends
from sqlmodel import Session, select

from app.ai.client import AIClient, get_ai_client
from app.config import Settings, get_settings
from app.db import get_session
from app.finnish.lemmas import Lemmatizer, get_lemmatizer
from app.models import User, UserSettings


def ensure_default_user(session: Session, settings: Settings) -> User:
    """Return the single local user, creating it (and its settings) on first use."""
    user = session.exec(select(User).where(User.email == settings.default_user_email)).first()
    if user is None:
        user = User(email=settings.default_user_email, display_name="Me")
        session.add(user)
        session.commit()
        session.refresh(user)
    if session.get(UserSettings, user.id) is None:
        session.add(
            UserSettings(
                user_id=user.id,
                transcription_provider=settings.transcription_provider,
                whisper_model=settings.whisper_model,
            )
        )
        session.commit()
    return user


def get_current_user(
    session: Annotated[Session, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> User:
    """The user making the request.

    There is no login yet, so this is always the default user. When
    authentication is added, only this function needs to change: every query
    already filters by the user it returns.
    """
    return ensure_default_user(session, settings)


SessionDep = Annotated[Session, Depends(get_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]
CurrentUser = Annotated[User, Depends(get_current_user)]
# Both are None when unavailable (no API key; Voikko not installed).
AIClientDep = Annotated[AIClient | None, Depends(get_ai_client)]
LemmatizerDep = Annotated[Lemmatizer | None, Depends(get_lemmatizer)]
