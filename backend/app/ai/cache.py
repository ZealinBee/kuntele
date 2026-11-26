"""Cache for AI responses, in the `ai_cache` table.

The key is a hash of everything that determines the answer: the kind of
question, the model, a prompt version and the inputs. Asking the same thing
twice never costs twice.
"""

import hashlib
import json
from collections.abc import Callable
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.models import AICache


def cache_key(kind: str, model: str, version: int, inputs: dict[str, Any]) -> str:
    payload = json.dumps(
        {"kind": kind, "model": model, "version": version, "inputs": inputs},
        sort_keys=True,
        ensure_ascii=False,
    )
    return hashlib.sha256(payload.encode()).hexdigest()


def cached(
    session: Session,
    *,
    kind: str,
    model: str,
    version: int,
    inputs: dict[str, Any],
    compute: Callable[[], dict[str, Any]],
) -> dict[str, Any]:
    """Return the cached response for these inputs, computing and storing it if new."""
    key = cache_key(kind, model, version, inputs)
    existing = session.exec(select(AICache).where(AICache.input_hash == key)).first()
    if existing is not None:
        return existing.response

    response = compute()
    session.add(AICache(input_hash=key, kind=kind, model=model, request=inputs, response=response))
    try:
        session.commit()
    except IntegrityError:
        # Another request stored the same answer in the meantime; that is fine.
        session.rollback()
    return response
