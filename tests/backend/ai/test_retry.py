"""Offline retry decisions at the service and HTTP transport boundaries."""

import asyncio
from unittest.mock import AsyncMock, call
from uuid import uuid4

import httpx
import pytest

from app.ai.exceptions import (
    AIContextError,
    AIInvalidResponseError,
    AIProviderError,
    AITimeoutError,
    ProviderFailure,
)
from app.ai.mock_provider import MockProvider
from app.ai.openai_provider import OpenAIProvider
from app.ai.prompts import build_follow_up_messages
from app.ai.retry import RetryPolicy
from app.ai.schemas import ConversationContext, PublicMessage
from app.ai.service import generate_follow_up, stream_follow_up


def conversation(text="کیف"):
    case_id = uuid4()
    return ConversationContext(
        case_id=case_id,
        messages=(PublicMessage(case_id=case_id, role="passenger", content=text),),
    )


async def run(context, provider, retry, streaming):
    if streaming:
        return "".join(
            [
                s
                async for s in stream_follow_up(
                    context, provider, expected_case_id=context.case_id, retry=retry
                )
            ]
        )
    return await generate_follow_up(
        context, provider, expected_case_id=context.case_id, retry=retry
    )


@pytest.mark.parametrize("streaming", [False, True])
@pytest.mark.parametrize("failure", [None, httpx.ConnectTimeout, httpx.PoolTimeout])
async def test_real_adapter_retries_only_verified_timeouts(streaming, failure):
    requests = []
    counts = []
    sleep = AsyncMock()

    def handle(request):
        requests.append(request.content)
        if failure and len(requests) == 1:
            raise failure("synthetic-secret")
        if streaming:
            return httpx.Response(
                200,
                content=b'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
            )
        return httpx.Response(
            200, json={"choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}]}
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        provider = OpenAIProvider(
            base_url="https://test.invalid/v1", api_key="fake", model="test", client=client
        )
        retry = RetryPolicy(sleep=sleep, on_attempt=counts.append)
        assert await run(conversation(), provider, retry, streaming) == "ok"
    assert counts == ([1, 2] if failure else [1])
    assert len(requests) == len(counts)
    assert len(set(requests)) == 1
    assert sleep.await_args_list == ([call(0.25)] if failure else [])


@pytest.mark.parametrize("streaming", [False, True])
@pytest.mark.parametrize(
    "failure", [httpx.ReadTimeout, httpx.WriteTimeout, httpx.ConnectError, 401, 403, 429, 503]
)
async def test_uncertain_or_rejected_requests_are_not_replayed(failure, streaming):
    calls = []

    def handle(request):
        calls.append(request)
        if isinstance(failure, int):
            return httpx.Response(failure)
        raise failure("synthetic-secret")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        provider = OpenAIProvider(
            base_url="https://test.invalid", api_key="fake", model="test", client=client
        )
        sleep = AsyncMock()
        with pytest.raises(AIProviderError) as caught:
            await run(conversation(), provider, RetryPolicy(sleep=sleep), streaming)
        assert not caught.value.safe_to_retry
        assert caught.value.__context__ is None
        assert "synthetic-secret" not in str(caught.value)
    assert len(calls) == 1
    sleep.assert_not_awaited()


async def test_connect_timeout_in_response_hook_does_not_prove_non_delivery():
    async def hook(response):
        raise httpx.ConnectTimeout("synthetic-secret")

    counts = []
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda request: httpx.Response(200)),
        event_hooks={"response": [hook]},
    ) as client:
        provider = OpenAIProvider(
            base_url="https://test.invalid", api_key="fake", model="test", client=client
        )
        with pytest.raises(AITimeoutError) as caught:
            context = conversation()
            await generate_follow_up(
                context,
                provider,
                expected_case_id=context.case_id,
                retry=RetryPolicy(on_attempt=counts.append),
            )
    assert not caught.value.safe_to_retry
    assert counts == [1]


@pytest.mark.parametrize("limit,delays", [(1, []), (2, [0.75]), (5, [0.75, 1.5, 2.0, 2.0])])
async def test_exhaustion_preserves_final_error_and_prompt(limit, delays):
    context = conversation()
    final = AIProviderError(category=ProviderFailure.NETWORK, safe_to_retry=True)
    provider = MockProvider()
    provider.complete = AsyncMock(
        side_effect=[AITimeoutError(safe_to_retry=True) for _ in delays] + [final]
    )
    sleep = AsyncMock()
    retry = RetryPolicy(max_attempts=limit, initial_delay=0.75, sleep=sleep)
    with pytest.raises(AIProviderError) as caught:
        await generate_follow_up(context, provider, expected_case_id=context.case_id, retry=retry)
    assert caught.value is final
    assert (
        provider.complete.await_args_list
        == [call(build_follow_up_messages(context, expected_case_id=context.case_id))] * limit
    )
    assert sleep.await_args_list == [call(delay) for delay in delays]


@pytest.mark.parametrize(
    "error",
    [
        AIProviderError(),
        AITimeoutError(),
        AIProviderError(category=ProviderFailure.NETWORK),
        AIInvalidResponseError(),
        AIProviderError(category=ProviderFailure.CLEANUP),
        AIProviderError(category=ProviderFailure.SERVER, safe_to_retry=True),
        AIProviderError(category=ProviderFailure.ACCESS, safe_to_retry=True),
        RuntimeError("unknown"),
    ],
)
async def test_unverified_or_ineligible_error_stops_immediately(error):
    provider = MockProvider()
    provider.complete = AsyncMock(side_effect=error)
    sleep = AsyncMock()
    with pytest.raises(type(error)) as caught:
        context = conversation()
        await generate_follow_up(
            context, provider, expected_case_id=context.case_id, retry=RetryPolicy(sleep=sleep)
        )
    assert caught.value is error
    provider.complete.assert_awaited_once()
    sleep.assert_not_awaited()


async def test_invalid_context_has_zero_attempts():
    counts = []
    invalid = ConversationContext(case_id=uuid4(), messages=())
    with pytest.raises(AIContextError):
        await generate_follow_up(
            invalid,
            MockProvider(),
            expected_case_id=invalid.case_id,
            retry=RetryPolicy(on_attempt=counts.append),
        )
    assert not counts


class ScriptedStream(MockProvider):
    def __init__(self, prefix=(), *, fail_close=False):
        super().__init__(chunk_delay=0)
        self.prefix = prefix
        self.fail_close = fail_close
        self.events = []

    def stream(self, messages):
        self.events.append("open")
        if self.events.count("open") == 1:
            return self
        return super().stream(messages)

    def __aiter__(self):
        self.parts = iter(self.prefix)
        return self

    async def __anext__(self):
        part = next(self.parts, None)
        if part is None:
            raise AITimeoutError(safe_to_retry=True)
        return part

    async def aclose(self):
        self.events.append("close")
        if self.fail_close:
            raise RuntimeError("synthetic-close-detail")


async def test_stream_closes_before_delay_and_does_not_duplicate_output():
    provider = ScriptedStream()

    async def sleep(delay):
        provider.events.append("delay")

    text = await run(conversation(), provider, RetryPolicy(sleep=sleep), True)
    assert provider.events == ["open", "close", "delay", "open"]
    assert text == await provider.complete([])


@pytest.mark.parametrize("prefix", [("متن",), (" ",), ("\n",), ("اول", " دوم")])
async def test_any_delivered_fragment_blocks_replay_even_with_safe_flag(prefix):
    provider = ScriptedStream(prefix)
    output = []
    with pytest.raises(AITimeoutError):
        context = conversation()
        async for part in stream_follow_up(context, provider, expected_case_id=context.case_id):
            output.append(part)
    assert output == list(prefix)
    assert provider.events == ["open", "close"]


async def test_failed_cleanup_prevents_next_attempt():
    provider = ScriptedStream(fail_close=True)
    with pytest.raises(AITimeoutError) as caught:
        await run(conversation(), provider, RetryPolicy(), True)
    assert not caught.value.safe_to_retry
    assert provider.events == ["open", "close"]


@pytest.mark.parametrize("streaming", [False, True])
async def test_cancel_pending_delay_prevents_future_attempts(streaming):
    sleeping = asyncio.Event()
    counts = []

    async def sleep(delay):
        sleeping.set()
        await asyncio.Event().wait()

    provider = ScriptedStream()
    provider.complete = AsyncMock(side_effect=AITimeoutError(safe_to_retry=True))
    retry = RetryPolicy(sleep=sleep, on_attempt=counts.append)
    async with asyncio.TaskGroup() as group:
        task = group.create_task(run(conversation(), provider, retry, streaming))
        await asyncio.wait_for(sleeping.wait(), 2)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    assert counts == [1]


async def test_concurrent_generations_keep_independent_budgets():
    barrier = asyncio.Barrier(4)

    class ConcurrentProvider(MockProvider):
        async def complete(self, messages):
            key = messages[-1].content
            if key not in seen:
                seen.add(key)
                await barrier.wait()
                raise AITimeoutError(safe_to_retry=True)
            return key

    seen = set()
    provider = ConcurrentProvider()
    retry = RetryPolicy(initial_delay=0)
    cases = [conversation(str(i)) for i in range(4)]
    async with asyncio.timeout(2):
        responses = await asyncio.gather(
            *(
                generate_follow_up(c, provider, expected_case_id=c.case_id, retry=retry)
                for c in cases
            )
        )
    assert responses == ["0", "1", "2", "3"]


async def test_mock_failure_still_stops_after_two_chunks():
    counts = []
    provider = MockProvider(chunk_delay=0, fail_after_two=True)
    context = conversation()
    chunks = stream_follow_up(
        context,
        provider,
        expected_case_id=context.case_id,
        retry=RetryPolicy(on_attempt=counts.append),
    )
    assert await anext(chunks) == "روی وسیله "
    assert await anext(chunks) == "نشونهٔ خاصی "
    with pytest.raises(AIProviderError):
        await anext(chunks)
    assert counts == [1]


@pytest.mark.parametrize("streaming", [False, True])
async def test_connect_timeout_while_reading_response_is_not_safe(streaming):
    class ResponseBody(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b""
            raise httpx.ConnectTimeout("synthetic-secret")

    counts = []
    transport = httpx.MockTransport(lambda request: httpx.Response(200, stream=ResponseBody()))
    async with httpx.AsyncClient(transport=transport) as client:
        provider = OpenAIProvider(
            base_url="https://test.invalid", api_key="fake", model="test", client=client
        )
        with pytest.raises(AITimeoutError) as caught:
            await run(conversation(), provider, RetryPolicy(on_attempt=counts.append), streaming)
    assert not caught.value.safe_to_retry
    assert counts == [1]


async def test_cancel_active_second_stream_closes_it_and_stops_retrying():
    active = asyncio.Event()
    closed = asyncio.Event()
    counts = []

    class Provider(MockProvider):
        async def stream(self, messages):
            if counts == [1]:
                raise AITimeoutError(safe_to_retry=True)
            try:
                yield "partial"
                active.set()
                await asyncio.Event().wait()
            finally:
                closed.set()

    retry = RetryPolicy(max_attempts=3, initial_delay=0, on_attempt=counts.append)
    context = conversation()
    chunks = stream_follow_up(context, Provider(), expected_case_id=context.case_id, retry=retry)
    assert await anext(chunks) == "partial"
    async with asyncio.TaskGroup() as group:
        task = group.create_task(anext(chunks))
        await asyncio.wait_for(active.wait(), 2)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    assert closed.is_set()
    assert counts == [1, 2]


async def test_stream_exhausts_default_budget_and_propagates_last_failure():
    counts = []
    last = AITimeoutError(safe_to_retry=True)

    class Provider(MockProvider):
        def stream(self, messages):
            if counts == [1]:
                raise AIProviderError(category=ProviderFailure.NETWORK, safe_to_retry=True)
            raise last

    retry = RetryPolicy(sleep=AsyncMock(), on_attempt=counts.append)
    with pytest.raises(AITimeoutError) as caught:
        context = conversation()
        await anext(
            stream_follow_up(context, Provider(), expected_case_id=context.case_id, retry=retry)
        )
    assert caught.value is last
    assert counts == [1, 2]


@pytest.mark.parametrize(
    "settings",
    [
        {"max_attempts": 0},
        {"max_attempts": 6},
        {"initial_delay": -1},
        {"initial_delay": float("inf")},
    ],
)
def test_invalid_retry_limits(settings):
    with pytest.raises(ValueError):
        RetryPolicy(**settings)


@pytest.mark.parametrize("streaming", [False, True])
async def test_takeover_during_backoff_stops_next_attempt(streaming):
    attempts = []
    active = True

    async def takeover(delay):
        nonlocal active
        active = False

    async def current():
        return active

    def timeout(request):
        raise httpx.ConnectTimeout("offline")

    retry = RetryPolicy(sleep=takeover, on_attempt=attempts.append, can_retry=current)
    async with httpx.AsyncClient(transport=httpx.MockTransport(timeout)) as client:
        provider = OpenAIProvider(
            base_url="https://provider.invalid", api_key="test", model="test", client=client
        )
        with pytest.raises(AITimeoutError):
            await run(conversation(), provider, retry, streaming)
    assert attempts == [1]
