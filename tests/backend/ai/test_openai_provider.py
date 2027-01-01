"""Offline tests exercising HTTPX against a simulated external endpoint."""

import asyncio
import json
import logging
import socket
import traceback
from contextlib import asynccontextmanager

import httpx
import pytest

from app.ai.exceptions import (
    AIInvalidResponseError,
    AIProviderError,
    AITimeoutError,
    ProviderFailure,
)
from app.ai.openai_provider import OpenAIProvider
from app.ai.provider import AIProvider
from app.ai.schemas import ModelMessage

MESSAGES = [ModelMessage(role="user", content="synthetic-prompt")]
DONE = b"data: [DONE]\n\n"


def event(payload):
    return b"data: " + json.dumps(payload, ensure_ascii=False).encode() + b"\n\n"


def delta(text, reason=None):
    return event({"choices": [{"delta": {"content": text}, "finish_reason": reason}]})


STOP = delta(None, "stop")


class Body(httpx.AsyncByteStream):
    def __init__(self, *chunks):
        self.chunks = chunks
        self.closed = False
        self.waiting = asyncio.Event()

    async def __aiter__(self):
        for chunk in self.chunks:
            if isinstance(chunk, asyncio.Event):
                self.waiting.set()
                await chunk.wait()
            elif isinstance(chunk, Exception):
                raise chunk
            else:
                yield chunk

    async def aclose(self):
        self.closed = True


@asynccontextmanager
async def endpoint(response, *, stream):
    requests = []

    def handle(request):
        requests.append(request)
        assert request.method == "POST"
        assert str(request.url) == "https://provider.invalid/project/v1/chat/completions"
        assert request.headers["Authorization"] == "Bearer synthetic-key"
        assert json.loads(request.content) == {
            "model": "test-model",
            "stream": stream,
            "messages": [{"role": "user", "content": "synthetic-prompt"}],
        }
        if isinstance(response, Exception):
            raise response
        return response

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        provider: AIProvider = OpenAIProvider(
            base_url="https://provider.invalid/project/v1/",
            api_key="synthetic-key",
            model="test-model",
            client=client,
        )
        yield provider
        assert len(requests) == 1
        assert not client.is_closed
        if isinstance(response, httpx.Response):
            assert response.is_closed


async def test_complete():
    text = "  answer\n"
    body = {"choices": [{"message": {"content": text}, "finish_reason": "stop"}]}
    async with endpoint(httpx.Response(200, json=body), stream=False) as provider:
        assert await provider.complete(MESSAGES) == text


@pytest.mark.parametrize(
    "body",
    [
        b"synthetic-response",
        b"null",
        b"{}",
        b'{"choices":[]}',
        b'{"choices":[null]}',
        b'{"choices":[{"finish_reason":"stop","message":{"content":" "}}]}',
        b'{"choices":[{"finish_reason":"stop","message":{"content":42}}]}',
        b'{"choices":[{"finish_reason":"length","message":{"content":"partial"}}]}',
        b'{"choices":[{"message":{"content":"partial"}}]}',
    ],
)
async def test_invalid_completion(body):
    async with endpoint(httpx.Response(200, content=body), stream=False) as provider:
        with pytest.raises(AIInvalidResponseError) as caught:
            await provider.complete(MESSAGES)
        assert caught.value.__context__ is None


async def test_incremental_delivery_preserves_whitespace_and_skips_empty_chunks():
    release = asyncio.Event()
    first = delta("  سلام")
    split = first.index("س".encode()) + 1
    body = Body(
        b": keepalive\r\n\r\ndata:\n\n",
        event({"choices": []}),
        event({"choices": [{"delta": {"role": "assistant"}}]}),
        delta(None),
        delta(""),
        first[:split],
        first[split:],
        release,
        delta(" ") + delta("\nthere\t") + STOP + event({"choices": []}) + DONE,
    )
    async with endpoint(httpx.Response(200, stream=body), stream=True) as provider:
        chunks = provider.stream(MESSAGES)
        assert await asyncio.wait_for(anext(chunks), 2) == "  سلام"
        assert not body.closed
        release.set()
        assert [chunk async for chunk in chunks] == [" ", "\nthere\t"]
        assert body.closed


@pytest.mark.parametrize(
    ("tail", "error"),
    [
        (b"", AIInvalidResponseError),
        (STOP, AIInvalidResponseError),
        (DONE, AIInvalidResponseError),
        (delta("", "length") + DONE, AIInvalidResponseError),
        (delta(123), AIInvalidResponseError),
        (b"data: synthetic-response\n\n", AIInvalidResponseError),
        (event({"error": {"message": "synthetic-response"}}), AIProviderError),
        (httpx.RemoteProtocolError("synthetic-response"), AIProviderError),
        (httpx.ReadTimeout("synthetic-response"), AITimeoutError),
    ],
)
async def test_interrupted_stream(tail, error):
    body = Body(delta("partial"), tail)
    async with endpoint(httpx.Response(200, stream=body), stream=True) as provider:
        chunks = provider.stream(MESSAGES)
        assert await anext(chunks) == "partial"
        with pytest.raises(error) as caught:
            await anext(chunks)
        assert type(caught.value) is error
        assert caught.value.__context__ is None
        assert body.closed


async def test_empty_stream():
    async with endpoint(httpx.Response(200, stream=Body(STOP, DONE)), stream=True) as provider:
        with pytest.raises(AIInvalidResponseError):
            await anext(provider.stream(MESSAGES))


@pytest.mark.parametrize("stream", [False, True])
@pytest.mark.parametrize(
    ("failure", "error"),
    [
        (429, AIProviderError),
        (503, AIProviderError),
        (httpx.ConnectError, AIProviderError),
        (httpx.ConnectTimeout, AITimeoutError),
    ],
)
async def test_failure_is_sanitized_and_never_retried(stream, failure, error, caplog):
    marker = "synthetic-response"
    response = httpx.Response(failure, text=marker) if isinstance(failure, int) else failure(marker)
    async with endpoint(response, stream=stream) as provider:
        with pytest.raises(error) as caught:
            if stream:
                await anext(provider.stream(MESSAGES))
            else:
                await provider.complete(MESSAGES)
        assert type(caught.value) is error
        assert caught.value.__context__ is None
        for secret in (marker, "synthetic-key", "synthetic-prompt"):
            assert secret not in str(caught.value) + caplog.text


async def test_cancel_pending_read():
    body = Body(delta("first"), asyncio.Event())
    async with endpoint(httpx.Response(200, stream=body), stream=True) as provider:
        chunks = provider.stream(MESSAGES)
        assert await anext(chunks) == "first"
        pending = asyncio.create_task(anext(chunks))
        await asyncio.wait_for(body.waiting.wait(), 2)
        pending.cancel()
        with pytest.raises(asyncio.CancelledError):
            await pending
        assert body.closed


async def test_early_close_releases_response():
    body = Body(delta("first"), STOP, DONE)
    async with endpoint(httpx.Response(200, stream=body), stream=True) as provider:
        chunks = provider.stream(MESSAGES)
        assert await anext(chunks) == "first"
        await chunks.aclose()
        assert body.closed


@pytest.mark.parametrize("stream", [False, True])
@pytest.mark.parametrize(
    ("status", "category"),
    [
        (401, ProviderFailure.ACCESS),
        (403, ProviderFailure.ACCESS),
        (429, ProviderFailure.RATE_LIMIT),
        (502, ProviderFailure.SERVER),
        (400, ProviderFailure.REQUEST),
        (307, ProviderFailure.REQUEST),
    ],
)
async def test_http_failure_classification(stream, status, category, caplog):
    caplog.set_level(logging.INFO)
    body = Body(b"synthetic-note synthetic-marker synthetic-prompt")
    response = httpx.Response(status, stream=body)
    async with endpoint(response, stream=stream) as provider:
        with pytest.raises(AIProviderError) as caught:
            if stream:
                await anext(provider.stream(MESSAGES))
            else:
                await provider.complete(MESSAGES)
    assert caught.value.category is category
    assert body.closed
    diagnostic = "".join(traceback.format_exception(caught.value)) + caplog.text
    for marker in ("synthetic-key", "synthetic-prompt", "synthetic-note", "synthetic-marker"):
        assert marker not in diagnostic


@pytest.mark.parametrize(
    ("failure", "category"),
    [
        (socket.gaierror, ProviderFailure.NETWORK),
        (httpx.ReadError, ProviderFailure.NETWORK),
        (httpx.ReadTimeout, ProviderFailure.TIMEOUT),
    ],
)
async def test_network_failure_during_completion(failure, category):
    body = Body(failure("synthetic-body"))
    async with endpoint(httpx.Response(200, stream=body), stream=False) as provider:
        with pytest.raises(AIProviderError) as caught:
            await provider.complete(MESSAGES)
    assert caught.value.category is category
    assert caught.value.__context__ is None
    assert body.closed


@pytest.mark.parametrize(
    ("bad_event", "error"),
    [
        (b"event: error\n\n", AIProviderError),
        (b"data broken\n\n", AIInvalidResponseError),
        (event({"choices": [{"delta": []}]}), AIInvalidResponseError),
    ],
)
async def test_bad_event_cannot_be_hidden_by_valid_finish(bad_event, error):
    body = Body(delta("first"), bad_event, STOP, DONE)
    async with endpoint(httpx.Response(200, stream=body), stream=True) as provider:
        chunks = provider.stream(MESSAGES)
        assert await anext(chunks) == "first"
        with pytest.raises(error) as caught:
            await anext(chunks)
        assert type(caught.value) is error
        assert body.closed


class BrokenCloseBody(Body):
    async def aclose(self):
        await super().aclose()
        raise RuntimeError("synthetic-close-detail")


async def test_cleanup_cannot_hide_timeout_after_partial_text():
    body = BrokenCloseBody(delta("first"), httpx.ReadTimeout("synthetic-detail"))
    async with endpoint(httpx.Response(200, stream=body), stream=True) as provider:
        chunks = provider.stream(MESSAGES)
        assert await anext(chunks) == "first"
        with pytest.raises(AITimeoutError) as caught:
            await anext(chunks)
        assert body.closed
        assert caught.value.__context__ is None


async def test_cleanup_cannot_hide_cancellation_before_first_text():
    body = BrokenCloseBody(asyncio.Event())
    async with endpoint(httpx.Response(200, stream=body), stream=True) as provider:
        async with asyncio.TaskGroup() as group:
            read = group.create_task(anext(provider.stream(MESSAGES)))
            await asyncio.wait_for(body.waiting.wait(), 2)
            read.cancel()
            with pytest.raises(asyncio.CancelledError):
                await read
        assert body.closed


async def test_standalone_cleanup_failure_is_sanitized():
    body = BrokenCloseBody(delta("text"), STOP, DONE)
    async with endpoint(httpx.Response(200, stream=body), stream=True) as provider:
        chunks = provider.stream(MESSAGES)
        assert await anext(chunks) == "text"
        with pytest.raises(AIProviderError) as caught:
            await anext(chunks)
    assert caught.value.category is ProviderFailure.CLEANUP
    assert caught.value.__context__ is None
    assert "synthetic-close-detail" not in str(caught.value)


async def test_direct_provider_rejects_sensitive_url_before_http_logging(caplog):
    caplog.set_level(logging.DEBUG)

    def unexpected_request(request):
        pytest.fail("Unsafe URL reached transport")

    async with httpx.AsyncClient(transport=httpx.MockTransport(unexpected_request)) as client:
        provider = OpenAIProvider(
            base_url="https://user:synthetic-password@provider.invalid/v1?key=synthetic-query",
            api_key="synthetic-key",
            model="test-model",
            client=client,
        )
        with pytest.raises(AIProviderError) as caught:
            await provider.complete(MESSAGES)
    assert caught.value.category is ProviderFailure.REQUEST
    for marker in ("synthetic-password", "synthetic-query", "synthetic-key"):
        assert marker not in caplog.text + str(caught.value)


async def test_httpx_automatic_close_failure_during_full_read_is_sanitized():
    body = BrokenCloseBody(b'{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}')
    async with endpoint(httpx.Response(200, stream=body), stream=False) as provider:
        with pytest.raises(AIProviderError) as caught:
            await provider.complete(MESSAGES)
    assert caught.value.category is ProviderFailure.CLEANUP
    assert caught.value.__context__ is None


@pytest.mark.parametrize("text", ["bad\x00text", "\ud800"])
@pytest.mark.parametrize("stream", [False, True])
async def test_invalid_database_or_unicode_text_never_reaches_chat(text, stream):
    part = "delta" if stream else "message"
    payload = json.dumps({"choices": [{part: {"content": text}, "finish_reason": "stop"}]})
    body = f"data: {payload}\n\ndata: [DONE]\n\n" if stream else payload
    async with endpoint(httpx.Response(200, text=body), stream=stream) as provider:
        with pytest.raises(AIInvalidResponseError):
            if stream:
                await anext(provider.stream(MESSAGES))
            else:
                await provider.complete(MESSAGES)


@pytest.mark.parametrize("content", [None, ""])
async def test_nullable_metadata_after_stop(content):
    metadata = {"content": content, "role": None, "tool_calls": None, "audio": None}
    tail = event({"choices": [{"delta": metadata, "finish_reason": None}]})
    body = Body(delta("رنگ؟"), STOP, tail, DONE)
    async with endpoint(httpx.Response(200, stream=body), stream=True) as provider:
        assert [part async for part in provider.stream(MESSAGES)] == ["رنگ؟"]


async def test_usage_without_choices_after_stop():
    body = Body(delta("رنگ؟"), STOP, event({"usage": {"total_tokens": 9}}), DONE)
    async with endpoint(httpx.Response(200, stream=body), stream=True) as provider:
        assert [part async for part in provider.stream(MESSAGES)] == ["رنگ؟"]
    assert body.closed
