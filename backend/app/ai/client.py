"""The one place that talks to the Claude API.

Everything the app asks Claude returns JSON matching a schema, so there is a
single entry point: `AIClient.complete_json`. Prompts live in tasks.py and
caching in cache.py.
"""

import json
import logging
from functools import lru_cache
from typing import Any, Protocol

import anthropic

from app.config import get_settings

logger = logging.getLogger(__name__)


class AIUnavailable(Exception):
    """No API key is configured, so AI features are switched off."""


class AIError(Exception):
    """A request to Claude failed; the message is safe to show to the user."""


class AIClient(Protocol):
    model: str

    def complete_json(
        self, *, system: str, user: str, schema: dict[str, Any], max_tokens: int = 4000
    ) -> dict[str, Any]:
        """Ask one question and get back JSON that matches `schema`."""


class ClaudeClient:
    def __init__(self, api_key: str, model: str) -> None:
        self.model = model
        self._client = anthropic.Anthropic(api_key=api_key)

    def complete_json(
        self, *, system: str, user: str, schema: dict[str, Any], max_tokens: int = 4000
    ) -> dict[str, Any]:
        try:
            response = self._client.messages.create(
                model=self.model,
                max_tokens=max_tokens,
                system=system,
                messages=[{"role": "user", "content": user}],
                output_config={
                    # These are small, well-defined tasks: little deliberation needed.
                    "effort": "low",
                    "format": {"type": "json_schema", "schema": schema},
                },
            )
        except anthropic.AuthenticationError as error:
            raise AIError("The Anthropic API key was rejected. Check it in .env.") from error
        except anthropic.PermissionDeniedError as error:
            raise AIError("The Anthropic API key may not use this model.") from error
        except anthropic.NotFoundError as error:
            raise AIError(f"The model “{self.model}” was not found. Check CLAUDE_MODEL.") from error
        except anthropic.RateLimitError as error:
            raise AIError("Claude is rate limited right now. Try again in a minute.") from error
        except anthropic.APIStatusError as error:
            logger.warning("Claude API error %s: %s", error.status_code, error.message)
            if error.status_code >= 500:
                raise AIError("Claude is having trouble right now. Try again shortly.") from error
            raise AIError(f"Claude rejected the request: {error.message}") from error
        except anthropic.APIConnectionError as error:
            raise AIError("Could not reach Claude. Check your internet connection.") from error

        if response.stop_reason == "refusal":
            raise AIError("Claude declined to answer this.")
        if response.stop_reason == "max_tokens":
            raise AIError("Claude's answer was cut off. Try again.")

        text = next((block.text for block in response.content if block.type == "text"), None)
        if text is None:
            raise AIError("Claude returned an empty answer.")
        try:
            return json.loads(text)
        except json.JSONDecodeError as error:
            raise AIError("Claude returned an answer that could not be read.") from error


@lru_cache
def get_ai_client() -> AIClient | None:
    """The Claude client, or None when no API key is configured."""
    settings = get_settings()
    if settings.anthropic_api_key is None:
        return None
    return ClaudeClient(settings.anthropic_api_key.get_secret_value(), settings.claude_model)
