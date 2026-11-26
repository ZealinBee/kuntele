"""Alembic environment: connects migrations to the app's models and database."""

from logging.config import fileConfig

from alembic import context
from sqlmodel import SQLModel
from sqlmodel.sql.sqltypes import AutoString

import app.models  # noqa: F401  (registers every table on SQLModel.metadata)
from app.config import get_settings
from app.db import make_engine
from app.models.base import UTCDateTime

config = context.config

# Tests pass `configure_logger=False` so Alembic does not reset their logging.
if config.config_file_name is not None and config.attributes.get("configure_logger", True):
    fileConfig(config.config_file_name)

target_metadata = SQLModel.metadata


def database_url() -> str:
    """Tests can pass a URL through `config.attributes`; otherwise use the app's."""
    return config.attributes.get("database_url") or get_settings().resolved_database_url


def render_item(type_: str, obj: object, autogen_context: object) -> str | bool:
    """Write our custom column types as plain SQLAlchemy types in migrations.

    Migration files then depend only on SQLAlchemy and keep working even if the
    app's own type classes are renamed later.
    """
    if type_ == "type":
        if isinstance(obj, UTCDateTime):
            return "sa.DateTime(timezone=True)"
        if isinstance(obj, AutoString):
            return "sa.String()"
    return False


def run_migrations_offline() -> None:
    context.configure(
        url=database_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_item=render_item,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = make_engine(database_url())
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            render_item=render_item,
            # SQLite cannot ALTER most things in place; batch mode rebuilds the
            # table instead. It is a no-op on Postgres.
            render_as_batch=True,
            compare_type=True,
        )
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
