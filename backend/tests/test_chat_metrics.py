"""Verify the log for each reply independently of the installed AI provider."""

import asyncio
import logging
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.models import Message
from app.modules.chat import response
from app.modules.chat.attempts import Run

pytestmark = pytest.mark.asyncio


@pytest.fixture
def metrics(monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger=response.logger.name)
    monkeypatch.setattr(response, "current", AsyncMock(return_value=True))

    async def finish(run, status, content):
        return status

    monkeypatch.setattr(response, "finish", finish)

    def counts():
        return [
            dict(field.split("=", 1) for field in record.getMessage().split())
            for record in caplog.records
            if record.name == response.logger.name and record.getMessage().startswith("chat=")
        ]

    return counts


def new_stream():
    reply = Message(id=uuid4(), case_id=uuid4(), stream_status="streaming")
    return response.ChatResponse(Run(reply, uuid4(), 0, [("passenger", "lost bag")]))


async def consume(stream):
    return b"".join([frame async for frame in stream.body_iterator])


@pytest.mark.parametrize("attempts", [0, 1, 2])
async def test_failure_logs_started_attempts(metrics, monkeypatch, attempts):
    async def failing(case_id, history, *, on_attempt):
        for number in range(1, attempts + 1):
            on_attempt(number)
        if attempts:
            yield "partial"
        raise RuntimeError("provider failed")

    monkeypatch.setattr(response.provider, "generate", failing)
    frames = await consume(new_stream())
    assert b"AI_PROVIDER_ERROR" in frames
    assert [entry["requests"] for entry in metrics()] == [str(attempts)]


async def test_cancel_during_retry(metrics, monkeypatch):
    retry_started = asyncio.Event()

    async def blocked(case_id, history, *, on_attempt):
        on_attempt(1)
        on_attempt(2)
        retry_started.set()
        await asyncio.Event().wait()
        yield "late"

    monkeypatch.setattr(response.provider, "generate", blocked)
    task = asyncio.create_task(consume(new_stream()))
    try:
        await asyncio.wait_for(retry_started.wait(), timeout=3)
    finally:
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    assert [entry["requests"] for entry in metrics()] == ["2"]


async def test_overlapping_streams_log_separate_counts(metrics, monkeypatch):
    single, retried = new_stream(), new_stream()
    retry_started = asyncio.Event()
    single_started = asyncio.Event()

    async def concurrent(case_id, history, *, on_attempt):
        on_attempt(1)
        if case_id == single.run.reply.case_id:
            single_started.set()
            await retry_started.wait()
        else:
            await single_started.wait()
            on_attempt(2)
            retry_started.set()
        yield "first"
        yield "second"

    monkeypatch.setattr(response.provider, "generate", concurrent)
    results = await asyncio.wait_for(asyncio.gather(consume(single), consume(retried)), timeout=3)
    assert all(b"message_end" in result for result in results)
    assert sorted((entry["chat"], entry["requests"]) for entry in metrics()) == sorted(
        [(str(single.run.reply.id), "1"), (str(retried.run.reply.id), "2")]
    )


async def test_metrics_match_model_input_and_joined_deltas(metrics, monkeypatch):
    from app.ai.mock_provider import MockProvider
    from app.ai.tokens import conversation_tokens, count_tokens

    monkeypatch.setenv("LLM_MODE", "mock")
    captured = []

    async def collect(self, messages):
        captured.extend(messages)
        yield "نشا"
        yield "نه؟"

    monkeypatch.setattr(MockProvider, "stream", collect)
    response_stream = new_stream()
    response_stream.run.history.extend([("agent", "پیگیری"), ("passenger", "کیف چرمی")])
    assert b"message_end" in await consume(response_stream)
    assert captured[0].role == "system"
    assert captured[2].content == "[پشتیبان] پیگیری"
    (entry,) = metrics()
    assert int(entry["input_tokens_est"]) == conversation_tokens(captured)
    assert int(entry["output_tokens_est"]) == count_tokens("نشانه؟")
    assert int(entry["requests"]) == 1
