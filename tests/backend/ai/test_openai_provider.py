"""Offline tests exercising HTTPX against a simulated external endpoint."""

import asyncio
import json
from contextlib import asynccontextmanager

import httpx
import pytest

from app.ai.exceptions import AIInvalidResponseError, AIProviderError, AITimeoutError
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
