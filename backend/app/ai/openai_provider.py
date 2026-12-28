"""Async Chat Completions adapter for OpenAI-compatible endpoints."""

import json
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager, nullcontext
from typing import Any

import httpx

from app.ai.exceptions import AIInvalidResponseError, AIProviderError, AITimeoutError
from app.ai.schemas import ModelMessage


_REQUEST_ERRORS = (httpx.HTTPError, httpx.InvalidURL, OSError, UnicodeError, json.JSONDecodeError)


def _safe_error(exc: Exception) -> AIProviderError:
    """Raise the returned error outside the handler to discard sensitive exception chains."""
    if isinstance(exc, (httpx.TimeoutException, TimeoutError)):
        return AITimeoutError()
    if isinstance(exc, (json.JSONDecodeError, UnicodeDecodeError, httpx.DecodingError)):
        return AIInvalidResponseError()
    return AIProviderError()


def _choice(data: str | bytes) -> dict[str, Any] | None:
    payload = json.loads(data)
    if not isinstance(payload, dict):
        raise AIInvalidResponseError()
    if payload.get("error") is not None:
        raise AIProviderError()
    choices = payload.get("choices")
    if not isinstance(choices, list):
        raise AIInvalidResponseError()
    if not choices:
        return None
    choice = choices[0]
    if not isinstance(choice, dict):
        raise AIInvalidResponseError()
    if choice.get("error") is not None or choice.get("finish_reason") == "error":
        raise AIProviderError()
    return choice


async def _events(response: httpx.Response) -> AsyncIterator[str]:
    """Collect upstream SSE data lines across arbitrary HTTP chunk boundaries."""
    parts = []
    async for line in response.aiter_lines():
        if line.startswith("data:"):
            parts.append(line[5:].removeprefix(" "))
        elif not line and parts:
            data = "\n".join(parts)
            parts.clear()
            if data.strip():
                yield data


class OpenAIProvider:
    """Use a versioned API base URL. A caller-supplied client stays caller-owned."""

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._url = base_url.rstrip("/") + "/chat/completions"
        self._api_key = api_key
        self._model = model
        self._client = client

    @asynccontextmanager
    async def _request(
        self, messages: Sequence[ModelMessage], *, stream: bool
    ) -> AsyncIterator[httpx.Response]:
        body = {
            "model": self._model,
            "messages": [message.model_dump() for message in messages],
            "stream": stream,
        }
        headers = {"Authorization": f"Bearer {self._api_key}"}
        # HTTPX defaults to zero transport retries.
        manager = (
            nullcontext(self._client)
            if self._client is not None
            else httpx.AsyncClient(timeout=30.0)
        )
        async with manager as client:
            async with client.stream(
                "POST", self._url, json=body, headers=headers, follow_redirects=False
            ) as response:
                if not response.is_success:
                    raise AIProviderError()
                yield response

    async def complete(self, messages: Sequence[ModelMessage]) -> str:
        try:
            async with self._request(messages, stream=False) as response:
                choice = _choice(await response.aread())
                if not choice or choice.get("finish_reason") != "stop":
                    raise AIInvalidResponseError()
                message = choice.get("message")
                text = message.get("content") if isinstance(message, dict) else None
                if not isinstance(text, str) or not text.strip():
                    raise AIInvalidResponseError()
                return text
        except _REQUEST_ERRORS as exc:
            error = _safe_error(exc)
        raise error

    async def stream(self, messages: Sequence[ModelMessage]) -> AsyncIterator[str]:
        stopped = False
        has_text = False
        try:
            async with self._request(messages, stream=True) as response:
                async for event in _events(response):
                    if event.strip() == "[DONE]":
                        if stopped and has_text:
                            return
                        raise AIInvalidResponseError()
                    choice = _choice(event)
                    if choice is None:
                        continue
                    reason = choice.get("finish_reason")
                    if stopped or reason not in (None, "stop"):
                        raise AIInvalidResponseError()
                    stopped = reason == "stop"
                    delta = choice.get("delta")
                    if delta is None:
                        continue
                    if not isinstance(delta, dict):
                        raise AIInvalidResponseError()
                    text = delta.get("content")
                    if text is None or text == "":
                        continue
                    if not isinstance(text, str):
                        raise AIInvalidResponseError()
                    has_text |= bool(text.strip())
                    yield text
                raise AIInvalidResponseError()
        except _REQUEST_ERRORS as exc:
            error = _safe_error(exc)
        raise error
