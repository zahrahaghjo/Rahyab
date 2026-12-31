"""Offline configuration, resource lifetime and deterministic provider tests."""

import asyncio
import os
from time import monotonic

import httpx
import pytest
from pydantic import SecretStr, ValidationError

from app.ai.config import AISettings
from app.ai.exceptions import AIProviderError
from app.ai.factory import open_provider
from app.ai.mock_provider import MockProvider
from app.ai.openai_provider import OpenAIProvider
from app.ai.schemas import ModelMessage

MESSAGES = [ModelMessage(role="user", content="test")]
REAL = {
    "LLM_MODE": "real",
    "LLM_BASE_URL": "https://provider.invalid/api/v1/project",
    "LLM_API_KEY": "synthetic-test-secret",
    "LLM_MODEL": "test/model",
}


@pytest.fixture(autouse=True)
def isolated_environment(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(os, "environ", {})


@pytest.mark.parametrize("mode", [None, "mock"])
async def test_offline_selection_never_creates_http_client(monkeypatch, mode):
    if mode:
        os.environ.update(dict.fromkeys(REAL, ""))
        os.environ["LLM_MODE"] = mode

    def unexpected_client(*args, **kwargs):
        pytest.fail("Mock mode must not create an HTTP client")

    monkeypatch.setattr(httpx, "AsyncClient", unexpected_client)
    async with open_provider() as provider:
        assert isinstance(provider, MockProvider)
        assert await provider.complete(MESSAGES) == "روی وسیله نشونهٔ خاصی بود که یادتون باشه؟"


@pytest.mark.parametrize("field", ["LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"])
@pytest.mark.parametrize("value", [None, "", "  \t "])
async def test_incomplete_real_settings_never_fall_back(field, value):
    os.environ.update(REAL)
    if value is None:
        del os.environ[field]
    else:
        os.environ[field] = value
    with pytest.raises(ValidationError) as caught:
        async with open_provider():
            pytest.fail("Invalid configuration selected a provider")
    assert field in str(caught.value)
    assert REAL["LLM_API_KEY"] not in str(caught.value)


@pytest.mark.parametrize("mode", ["", "invalid", "REAL"])
def test_mode_is_explicit(mode):
    os.environ.update(REAL, LLM_MODE=mode)
    with pytest.raises(ValidationError):
        AISettings()


@pytest.mark.parametrize("url", ["broken", "http://host.invalid", "https://host.invalid/?key=x"])
def test_reject_invalid_or_unsafe_base_url(url):
    os.environ.update(REAL, LLM_BASE_URL=url)
    with pytest.raises(ValidationError):
        AISettings()


def test_secret_masking(caplog):
    os.environ.update(REAL)
    config = AISettings()
    assert isinstance(config.llm_api_key, SecretStr)
    assert REAL["LLM_API_KEY"] not in repr(config) + config.model_dump_json() + caplog.text
    os.environ["LLM_MODEL"] = ""
    with pytest.raises(ValidationError) as caught:
        AISettings()
    assert REAL["LLM_API_KEY"] not in str(caught.value) + caught.value.json() + caplog.text


async def test_injected_client_and_settings():
    os.environ.update(REAL)
    config = AISettings()
    os.environ.clear()

    def handle(request):
        assert str(request.url) == REAL["LLM_BASE_URL"] + "/chat/completions"
        assert request.headers["Authorization"] == "Bearer " + REAL["LLM_API_KEY"]
        assert REAL["LLM_MODEL"].encode() in request.content
        choice = {"message": {"content": "ok"}, "finish_reason": "stop"}
        return httpx.Response(200, json={"choices": [choice]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        async with open_provider(config, client=client) as provider:
            assert isinstance(provider, OpenAIProvider)
            assert await provider.complete(MESSAGES) == "ok"
        assert not client.is_closed
    assert client.is_closed


async def test_factory_releases_owned_client_on_error():
    os.environ.update(REAL)
    with pytest.raises(RuntimeError, match="scope exit"):
        async with open_provider() as provider:
            assert isinstance(provider, OpenAIProvider)
            client = provider._client
            assert client is not None and not client.is_closed
            raise RuntimeError("scope exit")
    assert client.is_closed


async def test_four_demo_streams_overlap_and_preserve_timing():
    async with open_provider() as provider:

        async def collect(index):
            messages = [ModelMessage(role="user", content=str(index))]
            start = monotonic()
            return [(text, monotonic() - start) async for text in provider.stream(messages)]

        results = await asyncio.wait_for(asyncio.gather(*(collect(i) for i in range(4))), 8)
        for result in results:
            assert len(result) == 4
            assert "".join(text for text, _ in result) == await provider.complete(MESSAGES)
            for second, (_, elapsed) in enumerate(result, start=1):
                assert second - 0.1 <= elapsed < second + 2


async def test_failure_after_two_chunks_is_local_to_each_iteration():
    provider = MockProvider(chunk_delay=0, fail_after_two=True)
    for _ in range(2):
        chunks = []
        with pytest.raises(AIProviderError):
            async for text in provider.stream(MESSAGES):
                chunks.append(text)
        assert chunks == ["روی وسیله ", "نشونهٔ خاصی "]


async def test_cancellation_does_not_interrupt_another_stream():
    provider = MockProvider(chunk_delay=0.01)
    stream = provider.stream(MESSAGES)
    other = provider.stream(MESSAGES)
    pending = asyncio.create_task(anext(stream))
    first = asyncio.create_task(anext(other))
    await asyncio.sleep(0)
    pending.cancel()
    with pytest.raises(asyncio.CancelledError):
        await pending
    with pytest.raises(StopAsyncIteration):
        await anext(stream)
    parts = [await first] + [part async for part in other]
    assert len(parts) == 4
    assert "".join(parts) == await provider.complete(MESSAGES)
