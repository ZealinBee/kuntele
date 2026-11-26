"""Shared test fixtures: an isolated database and an API client per test."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlmodel import Session, SQLModel

import app.models  # noqa: F401  (registers every table)
from app.ai.client import get_ai_client
from app.config import Settings, get_settings
from app.db import get_session, make_engine
from app.finnish.lemmas import get_lemmatizer
from app.main import create_app


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    """Settings that point at a temporary directory and ignore the real .env."""
    return Settings(_env_file=None, data_dir=tmp_path)


@pytest.fixture
def engine(settings: Settings) -> Iterator[Engine]:
    engine = make_engine(settings.resolved_database_url)
    SQLModel.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture
def session(engine: Engine) -> Iterator[Session]:
    with Session(engine) as session:
        yield session


@pytest.fixture
def client(engine: Engine, settings: Settings) -> Iterator[TestClient]:
    def override_session() -> Iterator[Session]:
        with Session(engine) as session:
            yield session

    app = create_app()
    app.dependency_overrides[get_session] = override_session
    app.dependency_overrides[get_settings] = lambda: settings
    # Tests must never call the real Claude API or depend on Voikko being installed.
    app.dependency_overrides[get_ai_client] = lambda: None
    app.dependency_overrides[get_lemmatizer] = lambda: None
    # No `with` block: the lifespan (which touches the real database) is skipped.
    yield TestClient(app)
