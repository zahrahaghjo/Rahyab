"""Async Chat Completions adapter for OpenAI-compatible endpoints."""

import json
from collections.abc import AsyncIterator, Callable, Sequence
from contextlib import asynccontextmanager, nullcontext
from typing import Any

import httpx
from pydantic import ValidationError

from app.ai.exceptions import (
    AIContextError,
    AIInvalidResponseError,
    AIProviderError,
    AITimeoutError,
    ProviderFailure,
)
from app.ai.provider import closing_resource
from app.ai.schemas import ModelMessage


UsageCallback = Callable[[dict[str, int]], None]

_REQUEST_ERRORS = (httpx.HTTPError, httpx.InvalidURL, OSError, UnicodeError)


def _safe_error(exc: Exception) -> AIProviderError:
    """Raise the returned error outside the handler to discard sensitive exception chains."""
    if isinstance(exc, (httpx.TimeoutException, TimeoutError)):
        return AITimeoutError()
    if isinstance(exc, (UnicodeDecodeError, httpx.DecodingError)):
        return AIInvalidResponseError()
    if isinstance(exc, httpx.CloseError):
        return AIProviderError(category=ProviderFailure.CLEANUP)
    if isinstance(exc, (httpx.NetworkError, httpx.RemoteProtocolError, OSError)):
        return AIProviderError(category=ProviderFailure.NETWORK)
    return AIProviderError(category=ProviderFailure.REQUEST)


def _status_error(status: int) -> AIProviderError:
    if status in (401, 403):
        return AIProviderError(category=ProviderFailure.ACCESS)
    if status == 429:
        return AIProviderError(category=ProviderFailure.RATE_LIMIT)
    if 500 <= status < 600:
        return AIProviderError(category=ProviderFailure.SERVER)
    return AIProviderError(category=ProviderFailure.REQUEST)


def _choice(data: str | bytes, on_usage: UsageCallback | None) -> dict[str, Any] | None:
    try:
        payload = json.loads(data)
    except (ValueError, RecursionError):
        # Drop the decoder's input before raising a public error.
        payload = None
    if not isinstance(payload, dict):
        raise AIInvalidResponseError()
    if payload.get("error") is not None:
        raise AIProviderError()
    # Some compatible servers omit choices entirely on usage-only frames.
    choices = payload.get("choices", [] if isinstance(payload.get("usage"), dict) else None)
    if not isinstance(choices, list):
        raise AIInvalidResponseError()
    # Streaming usage may arrive in a final event with an empty choices array.
    usage = payload.get("usage")
    if on_usage is not None and isinstance(usage, dict):
        counters = {
            key: usage[key]
            for key in ("prompt_tokens", "completion_tokens", "total_tokens")
            if type(usage.get(key)) is int and usage[key] >= 0
        }
        if counters:
            on_usage(counters)
    if not choices:
        return None
    choice = choices[0]
    if not isinstance(choice, dict):
        raise AIInvalidResponseError()
    if choice.get("error") is not None or choice.get("finish_reason") == "error":
        raise AIProviderError()
    return choice


def _validate_text(text: object) -> str:
    # Escaped lone surrogates and NUL can survive JSON decoding but break SSE or PostgreSQL.
    if not isinstance(text, str) or "\x00" in text:
        raise AIInvalidResponseError()
    try:
        text.encode("utf-8")
    except UnicodeEncodeError:
        pass
    else:
        return text
    raise AIInvalidResponseError()


async def _events(response: httpx.Response) -> AsyncIterator[str]:
    """Collect upstream SSE data lines across arbitrary HTTP chunk boundaries."""
    parts = []
    async for line in response.aiter_lines():
        if line.startswith("data:"):
            parts.append(line[5:].removeprefix(" "))
        elif line.startswith("event:") and line[6:].strip() == "error":
            raise AIProviderError()
        elif line and not line.startswith((":", "event:", "id:", "retry:")):
            raise AIInvalidResponseError()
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
        on_usage: UsageCallback | None = None,
        json_object: bool = False,
    ) -> None:
        self._url = base_url.rstrip("/") + "/chat/completions"
        self._api_key = api_key
        self._model = model
        self._client = client
        self._on_usage = on_usage
        self._json_object = json_object

    @asynccontextmanager
    async def _request(
        self, messages: Sequence[ModelMessage], *, stream: bool
    ) -> AsyncIterator[httpx.Response]:
        turns = []
        for message in messages:
            if not isinstance(message, ModelMessage):
                raise AIContextError()
            try:
                turn = ModelMessage.model_validate(message)
            except ValidationError:
                turn = None
            if turn is None:
                raise AIContextError()
            turns.append({"role": turn.role, "content": turn.content})
        body = {"model": self._model, "messages": turns, "stream": stream}
        if self._json_object and not stream:
            body["response_format"] = {"type": "json_object"}
            # This endpoint can mix reasoning and final JSON in the content field.
            if self._url == "https://api.avalai.ir/v1/chat/completions" and self._model.startswith(
                "deepseek-v4"
            ):
                body["thinking"] = {"type": "disabled"}
        headers = {"Authorization": f"Bearer {self._api_key}"}
        # Guard direct construction too. HTTPX can log the request URL.
        url = httpx.URL(self._url)
        if url.userinfo or url.query or url.fragment:
            raise AIProviderError(category=ProviderFailure.REQUEST)
        # HTTPX defaults to zero transport retries.
        manager = (
            nullcontext(self._client)
            if self._client is not None
            else closing_resource(httpx.AsyncClient(timeout=30.0))
        )
        async with manager as client:
            request = client.build_request("POST", url, json=body, headers=headers)
            try:
                response = await client.send(request, stream=True, follow_redirects=False)
            except (httpx.PoolTimeout, httpx.ConnectTimeout):
                # Leave the handler before raising to discard sensitive exception chains.
                response = None
            if response is None:
                # Auth flows or hooks may raise these timeouts after transmission.
                safe = client.auth is None and not any(client.event_hooks.values())
                raise AITimeoutError(safe_to_retry=safe)
            async with closing_resource(response):
                if not response.is_success:
                    raise _status_error(response.status_code)
                try:
                    yield response
                except AIProviderError:
                    raise
                except Exception:
                    # HTTPX also closes the response while reading the last byte.
                    if not response.is_closed:
                        raise
                    raise httpx.CloseError("Response cleanup failed.") from None

    async def complete(self, messages: Sequence[ModelMessage]) -> str:
        try:
            async with self._request(messages, stream=False) as response:
                choice = _choice(await response.aread(), self._on_usage)
                if not choice or choice.get("finish_reason") != "stop":
                    raise AIInvalidResponseError()
                message = choice.get("message")
                text = message.get("content") if isinstance(message, dict) else None
                if not _validate_text(text).strip():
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
                    choice = _choice(event, self._on_usage)
                    if choice is None:
                        continue
                    reason = choice.get("finish_reason")
                    delta = choice.get("delta")
                    # AvalAI may serialize an empty trailing delta with nullable fields.
                    if stopped and reason is None and (
                        delta is None
                        or isinstance(delta, dict)
                        and all(value in (None, "", []) for value in delta.values())
                    ):
                        continue
                    if stopped or reason not in (None, "stop"):
                        raise AIInvalidResponseError()
                    stopped = reason == "stop"
                    if delta is None:
                        continue
                    if not isinstance(delta, dict):
                        raise AIInvalidResponseError()
                    text = delta.get("content")
                    if text is None or text == "":
                        continue
                    has_text |= bool(_validate_text(text).strip())
                    yield text
                raise AIInvalidResponseError()
        except _REQUEST_ERRORS as exc:
            error = _safe_error(exc)
        raise error
