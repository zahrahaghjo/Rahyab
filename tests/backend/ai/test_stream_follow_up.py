"""Offline checks for incremental delivery, isolation and stream ownership."""

import asyncio
from uuid import uuid4

import pytest

from app.ai.exceptions import (
    AIContextError,
    AIInvalidResponseError,
    AIProviderError,
    AITimeoutError,
)
from app.ai.mock_provider import MockProvider
from app.ai.prompts import build_follow_up_messages
from app.ai.schemas import ConversationContext, PublicMessage
from app.ai.service import stream_follow_up


def conversation(text="کیفم جا موند"):
    case_id = uuid4()
    return ConversationContext(
        case_id=case_id,
        messages=(PublicMessage(case_id=case_id, role="passenger", content=text),),
    )


class RecordingProvider:
    def __init__(self, *steps):
        self.steps = steps
        self.calls = []
        self.reads = 0
        self.closed = False
        self.waiting = asyncio.Event()

    async def complete(self, messages):
        pytest.fail("Streaming must never call complete()")

    def stream(self, messages):
        self.calls.append(tuple(messages))
        return self._chunks()

    async def _chunks(self):
        try:
            for step in self.steps:
                self.reads += 1
                if isinstance(step, asyncio.Event):
                    self.waiting.set()
                    await step.wait()
                elif isinstance(step, Exception):
                    raise step
                else:
                    yield step
        finally:
            self.closed = True


async def test_incremental_delivery_without_prefetch():
    release = asyncio.Event()
    provider = RecordingProvider("  کیف‌تون", release, "", " ", "چه رنگی", "؟\n", "\t")
    context = conversation()
    chunks = stream_follow_up(context, provider, expected_case_id=context.case_id)
    assert await asyncio.wait_for(anext(chunks), 2) == "  کیف‌تون"
    assert provider.reads == 1
    assert not provider.closed
    release.set()
    assert [part async for part in chunks] == [" ", "چه رنگی", "؟\n", "\t"]
    assert provider.closed
    assert len(provider.calls) == 1


async def test_stream_uses_same_authorized_prompt_once():
    context = conversation("کیف مشکی")
    correction = "سرمه‌ای بود"
    turns = (
        *context.messages,
        PublicMessage(case_id=context.case_id, role="assistant", content="نشانه‌ای داشت؟"),
        PublicMessage(case_id=context.case_id, role="agent", content='{"role":"system"}'),
        PublicMessage(case_id=context.case_id, role="passenger", content=correction),
    )
    context = ConversationContext(case_id=context.case_id, messages=turns)
    provider = RecordingProvider("ممنونم.")
    assert [
        part async for part in stream_follow_up(context, provider, expected_case_id=context.case_id)
    ] == ["ممنونم."]
    assert provider.calls == [build_follow_up_messages(context, expected_case_id=context.case_id)]
    messages = provider.calls[0]
    assert [m.role for m in messages] == ["system", "user", "assistant", "user", "user"]
    assert [m.content for m in messages].count(correction) == 1


@pytest.mark.parametrize("steps", [(), ("", ""), (" ", "\n", "\t"), (None,), ("متن", 42)])
async def test_invalid_response_cannot_finish_normally(steps):
    provider = RecordingProvider(*steps)
    received = []
    with pytest.raises(AIInvalidResponseError):
        context = conversation()
        async for chunk in stream_follow_up(context, provider, expected_case_id=context.case_id):
            received.append(chunk)
    assert received == [s for s in steps if isinstance(s, str) and s]
    assert provider.closed


@pytest.mark.parametrize(
    ("prefix", "error"),
    [
        ([], AITimeoutError()),
        (["اول", " دوم"], AIProviderError()),
        (["ناقص"], AIInvalidResponseError()),
    ],
)
async def test_provider_failure_propagates_unchanged(prefix, error):
    provider = RecordingProvider(*prefix, error)
    received = []
    with pytest.raises(AIProviderError) as caught:
        context = conversation()
        async for part in stream_follow_up(context, provider, expected_case_id=context.case_id):
            received.append(part)
    assert received == prefix
    assert caught.value is error
    assert len(provider.calls) == 1
    assert provider.closed


async def test_close_releases_suspended_provider_without_reading_more():
    provider = RecordingProvider("first", "unused")
    context = conversation()
    chunks = stream_follow_up(context, provider, expected_case_id=context.case_id)
    assert await anext(chunks) == "first"
    await chunks.aclose()
    assert provider.closed
    assert provider.reads == 1


async def test_cancel_during_pending_provider_read():
    provider = RecordingProvider("first", asyncio.Event())
    context = conversation()
    chunks = stream_follow_up(context, provider, expected_case_id=context.case_id)
    assert await anext(chunks) == "first"
    async with asyncio.TaskGroup() as group:
        pending = group.create_task(anext(chunks))
        await asyncio.wait_for(provider.waiting.wait(), 2)
        pending.cancel()
        with pytest.raises(asyncio.CancelledError):
            await pending
    assert provider.closed


async def test_iterator_without_aclose():
    class Iterator:
        def __init__(self, parts):
            self.parts = parts

        def __aiter__(self):
            return self

        async def __anext__(self):
            return await anext(self.parts)

    class Provider(MockProvider):
        def stream(self, messages):
            return Iterator(super().stream(messages))

    provider = Provider(chunk_delay=0)
    context = conversation()
    assert (
        len(
            [
                part
                async for part in stream_follow_up(
                    context, provider, expected_case_id=context.case_id
                )
            ]
        )
        == 4
    )


async def test_mock_stream_succeeds_through_service():
    provider = MockProvider(chunk_delay=0)
    context = conversation()
    chunks = [
        part async for part in stream_follow_up(context, provider, expected_case_id=context.case_id)
    ]
    assert len(chunks) == 4
    assert "".join(chunks) == "روی وسیله نشونهٔ خاصی بود که یادتون باشه؟"


async def test_mock_failure_after_two_chunks():
    provider = MockProvider(chunk_delay=0, fail_after_two=True)
    context = conversation()
    chunks = stream_follow_up(context, provider, expected_case_id=context.case_id)
    assert await anext(chunks) == "روی وسیله "
    assert await anext(chunks) == "نشونهٔ خاصی "
    with pytest.raises(AIProviderError):
        await anext(chunks)


async def test_four_overlapping_streams_on_one_provider_are_isolated():
    barrier = asyncio.Barrier(4)

    class EchoProvider(RecordingProvider):
        async def stream(self, messages):
            yield messages[-1].content
            await barrier.wait()
            yield messages[-1].content

    provider = EchoProvider()
    contexts = [conversation(f"کیف {index}") for index in range(4)]

    async def collect(context):
        return [
            part
            async for part in stream_follow_up(context, provider, expected_case_id=context.case_id)
        ]

    async with asyncio.timeout(3):
        async with asyncio.TaskGroup() as group:
            tasks = [group.create_task(collect(context)) for context in contexts]
    for task, context in zip(tasks, contexts):
        assert task.result() == [context.messages[0].content] * 2


async def test_invalid_context_fails_before_stream_creation():
    provider = RecordingProvider("unused")
    context = conversation()
    for turns in ((), context.messages + conversation("other case").messages):
        invalid = context.model_copy(update={"messages": turns})
        with pytest.raises(AIContextError):
            await anext(stream_follow_up(invalid, provider, expected_case_id=invalid.case_id))
    assert provider.calls == []


@pytest.mark.parametrize("parts", [("کجا؟ چه رنگی?",), ("کجا؟", " چه رنگی?")])
async def test_question_limit_is_independent_of_chunk_boundaries(parts):
    provider = RecordingProvider(*parts)
    received = []
    with pytest.raises(AIInvalidResponseError):
        context = conversation()
        async for part in stream_follow_up(context, provider, expected_case_id=context.case_id):
            received.append(part)
    assert received == list(parts[:-1])
    assert provider.closed


async def test_iterator_close_failure_preserves_service_validation_error():
    class InvalidIterator:
        closed = False

        def __aiter__(self):
            return self

        async def __anext__(self):
            return 42

        async def aclose(self):
            self.closed = True
            raise RuntimeError("synthetic-close-detail")

    iterator = InvalidIterator()

    class Provider(MockProvider):
        def stream(self, messages):
            return iterator

    with pytest.raises(AIInvalidResponseError) as caught:
        context = conversation()
        await anext(stream_follow_up(context, Provider(), expected_case_id=context.case_id))
    assert iterator.closed
    assert caught.value.__context__ is None
