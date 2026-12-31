"""Delayed summary generation with independent sessions and controlled offline providers."""

import asyncio
from contextlib import asynccontextmanager
from dataclasses import replace
from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.ai.exceptions import AIProviderError, AITimeoutError, ProviderFailure
from app.ai.retry import RetryPolicy
from app.ai.mock_provider import SummaryMockProvider
from app.core.exceptions import AppException
from app.database.base import Base
from app.models import Case, CaseSummary, Message, Trip, User, Vehicle
from app.modules.summaries import repository, service
from app.modules.summaries.schemas import SummaryPatch, SummaryReview

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def session_factory(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'generation.db'}")
    try:
        async with engine.begin() as conn:
            tables = [
                model.__table__ for model in (User, Vehicle, Trip, Case, Message, CaseSummary)
            ]
            await conn.run_sync(Base.metadata.create_all, tables=tables)
        yield async_sessionmaker(engine, expire_on_commit=False)
    finally:
        await engine.dispose()


@pytest_asyncio.fixture
async def case(session_factory, accounts_and_trips, monkeypatch):
    monkeypatch.setenv("LLM_MODE", "mock")
    ids = accounts_and_trips
    async with session_factory.begin() as session:
        case = Case(
            passenger_id=ids["passenger_a_id"],
            trip_id=ids["passenger_a_shared_trip_id"],
            assigned_agent_id=ids["agent_id"],
            assignment_version=7,
            status="in_progress",
            item_type="bag",
            description="private-description",
        )
        session.add(case)
        await session.flush()
        session.add(
            Message(
                case_id=case.id,
                role="passenger",
                sender_id=case.passenger_id,
                content="کیف آبی با بند چرمی جا ماند.",
            )
        )
    return case


async def generate(session, case):
    return await service.create_summary(session, case.id, case.assigned_agent_id)


async def test_simultaneous_first_inserts(session_factory, case, monkeypatch):
    barrier = asyncio.Barrier(2)
    complete = SummaryMockProvider.complete

    async def synchronized(self, messages):
        await barrier.wait()
        return await complete(self, messages)

    monkeypatch.setattr(SummaryMockProvider, "complete", synchronized)

    async def writer():
        async with session_factory() as session:
            try:
                return await generate(session, case)
            except AppException as exc:
                assert (exc.status_code, exc.code) == (409, "SUMMARY_ALREADY_EXISTS")
                return None

    results = await asyncio.wait_for(asyncio.gather(writer(), writer()), 10)
    (winner,) = [row for row in results if row is not None]
    async with session_factory() as session:
        assert (await session.scalars(select(CaseSummary.id))).one() == winner.id


async def test_provider_returns_despite_cancellation(session_factory, case, monkeypatch):
    started = asyncio.Event()
    complete = SummaryMockProvider.complete

    async def suppress_cancel(self, messages):
        started.set()
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            return await complete(self, messages)

    monkeypatch.setattr(SummaryMockProvider, "complete", suppress_cancel)
    async with session_factory() as session:
        task = asyncio.create_task(generate(session, case))
        await asyncio.wait_for(started.wait(), 5)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert not session.in_transaction()
        assert await session.scalar(select(CaseSummary.id)) is None


@asynccontextmanager
async def pending_generation(session, case, monkeypatch, outcome=None):
    """Pause only the first provider call and always drain the task on test failure."""
    started = asyncio.Event()
    release = asyncio.Event()
    complete = SummaryMockProvider.complete
    calls = []

    async def delayed(self, messages):
        calls.append(messages)
        if len(calls) == 1:
            assert not session.in_transaction()
            started.set()
            await release.wait()
            if isinstance(outcome, Exception):
                raise outcome
            if outcome is not None:
                return outcome
        return await complete(self, messages)

    monkeypatch.setattr(SummaryMockProvider, "complete", delayed)
    task = asyncio.create_task(generate(session, case))
    try:
        await asyncio.wait_for(started.wait(), 5)
        yield task, release, calls
    finally:
        release.set()
        await asyncio.gather(task, return_exceptions=True)


@pytest.mark.parametrize("decision", [None, "approved", "rejected", "stale"])
async def test_late_generation_preserves_winner(session_factory, case, monkeypatch, decision):
    agent = case.assigned_agent_id
    async with session_factory() as first, session_factory() as second:
        async with pending_generation(first, case, monkeypatch) as (late, release, calls):
            winner = await generate(second, case)
            assert winner.version == 1 and winner.status == "draft"
            edited = await service.mutate_summary(
                second,
                case.id,
                agent,
                SummaryPatch(
                    expected_version=1,
                    item_specifications="کیف سرمه‌ای با بند چرمی",
                    suggested_question="رنگ بند چه بود؟",
                ),
            )
            assert edited.version == 2 and edited.id == winner.id
            if decision == "stale":
                async with second.begin():
                    second.add(
                        Message(
                            case_id=case.id,
                            role="passenger",
                            sender_id=case.passenger_id,
                            content="بند قهوه‌ای بود.",
                        )
                    )
                    await second.flush()
                    edited = await service.mark_stale(second, case.id, winner.id, agent, 2)
            elif decision:
                edited = await service.mutate_summary(
                    second, case.id, agent, SummaryReview(expected_version=2, decision=decision)
                )
            assert edited.status == (decision or "draft")
            assert edited.version == (3 if decision else 2)
            release.set()
            with pytest.raises(AppException) as caught:
                await late
            assert (caught.value.status_code, caught.value.code) == (409, "SUMMARY_ALREADY_EXISTS")
            assert not first.in_transaction()
            assert await service.get_summary(first, case.id, agent) == edited
            with pytest.raises(AppException) as duplicate:
                await generate(first, case)
            assert duplicate.value.code == "SUMMARY_ALREADY_EXISTS"
            assert len(calls) == 2
            row = (await first.scalars(select(CaseSummary))).one()
            assert row.created_by_id == agent and row.source_message_count == 1
            assert row.reviewed_by_id == (agent if decision in ("approved", "rejected") else None)
            assert (
                row.reviewed_at == edited.reviewed_at.replace(tzinfo=None)
                if edited.reviewed_at
                else row.reviewed_at is None
            )


@pytest.mark.parametrize(
    "change",
    ["passenger", "agent", "complete", "delete", "replace", "edit_trimmed", "internal", "other"],
)
async def test_full_source_rechecked(session_factory, case, monkeypatch, change):
    async with session_factory.begin() as writer:
        if change == "complete":
            reply = Message(
                case_id=case.id, role="assistant", content="", stream_status="streaming"
            )
            writer.add(reply)
        elif change == "edit_trimmed":
            # Pick an omitted turn from the actual payload instead of assuming a rank.
            turns = [
                Message(
                    case_id=case.id,
                    role="agent",
                    sender_id=case.assigned_agent_id,
                    content=f"پیام پشتیبان شماره {i} درباره کیف",
                )
                for i in range(60)
            ]
            writer.add_all(turns)
    async with session_factory() as session:
        async with pending_generation(session, case, monkeypatch) as (task, release, calls):
            payload = " ".join(m.content for m in calls[0])
            assert str(case.id) not in payload and "private-description" not in payload
            async with session_factory.begin() as writer:
                if change == "complete":
                    row = await writer.get(Message, reply.id)
                    row.stream_status = "completed"
                    row.content = "چه رنگی بود؟"
                elif change == "edit_trimmed":
                    omitted = next(m for m in turns if m.content not in payload)
                    row = await writer.get(Message, omitted.id)
                    row.content = "اطلاعات جدید"
                elif change in ("delete", "replace"):
                    row = await writer.scalar(select(Message))
                    await writer.delete(row)
                    if change == "replace":
                        writer.add(
                            Message(
                                case_id=case.id,
                                role=row.role,
                                sender_id=row.sender_id,
                                content=row.content,
                                created_at=row.created_at,
                            )
                        )
                elif change in ("agent", "internal"):
                    writer.add(
                        Message(
                            case_id=case.id,
                            role="agent",
                            sender_id=case.assigned_agent_id,
                            content="نشانه دیگری دارد؟",
                            visibility="internal" if change == "internal" else "public",
                        )
                    )
                else:
                    target = case
                    if change == "other":
                        target = Case(
                            passenger_id=case.passenger_id,
                            trip_id=case.trip_id,
                            item_type="bag",
                            description="Other",
                        )
                        writer.add(target)
                        await writer.flush()
                    writer.add(
                        Message(
                            case_id=target.id,
                            role="passenger",
                            sender_id=case.passenger_id,
                            content="اصلاح می‌کنم.",
                        )
                    )
            release.set()
            if change in ("internal", "other"):
                result = await task
                assert result.version == result.source_message_count == 1
            else:
                with pytest.raises(AppException) as caught:
                    await task
                assert caught.value.code == "SUMMARY_SOURCE_CHANGED"
                assert await session.scalar(select(CaseSummary.id)) is None
            assert len(calls) == 1


async def test_return_to_original_agent_is_a_new_assignment(session_factory, case, monkeypatch):
    async with session_factory() as session:
        # Keep a strong reference to an ORM instance across the generation.
        cached = await session.get(Case, case.id)
        async with pending_generation(session, case, monkeypatch) as (task, release, _):
            async with session_factory.begin() as writer:
                other = User(role="agent", username="second", password_hash="unused")
                writer.add(other)
                await writer.flush()
                row = await writer.get(Case, case.id)
                row.assigned_agent_id = other.id
                row.assignment_version += 1
            async with session_factory.begin() as writer:
                row = await writer.get(Case, case.id)
                row.assigned_agent_id = case.assigned_agent_id
                row.assignment_version += 1
            release.set()
            with pytest.raises(AppException) as caught:
                await task
            assert caught.value.code == "SUMMARY_ACCESS_CHANGED"
            await session.refresh(cached)
            assert cached.assignment_version == case.assignment_version + 2
            assert await session.scalar(select(CaseSummary.id)) is None


@pytest.mark.parametrize(
    "outcome,code",
    [
        (AITimeoutError(), "AI_TIMEOUT"),
        ("private-invalid-output", "AI_INVALID_RESPONSE"),
        (AIProviderError(category=ProviderFailure.SERVER), "AI_PROVIDER_ERROR"),
        (AITimeoutError(safe_to_retry=True), "AI_TIMEOUT"),
    ],
)
async def test_delayed_failure_keeps_edit(session_factory, case, monkeypatch, outcome, code):
    async with session_factory() as session, session_factory() as writer:
        async with pending_generation(session, case, monkeypatch, outcome) as (
            task,
            release,
            calls,
        ):
            await generate(writer, case)
            edited = await service.mutate_summary(
                writer,
                case.id,
                case.assigned_agent_id,
                SummaryPatch(expected_version=1, missing_information="جنس بند نامشخص است."),
            )
            if getattr(outcome, "safe_to_retry", False):

                async def retry_failure(self, messages):
                    calls.append(messages)
                    raise AITimeoutError(safe_to_retry=True)

                monkeypatch.setattr(SummaryMockProvider, "complete", retry_failure)
            release.set()
            with pytest.raises(AppException) as caught:
                await task
            assert caught.value.status_code == 503 and caught.value.code == code
            assert "private-invalid-output" not in caught.value.message
            assert len(calls) == (3 if getattr(outcome, "safe_to_retry", False) else 2)
            assert await service.get_summary(session, case.id, case.assigned_agent_id) == edited


@pytest.mark.parametrize("phase", ["provider", "backoff"])
async def test_cancellation_closes_provider_without_retry(
    session_factory, case, monkeypatch, phase
):
    waiting = asyncio.Event()
    closed = asyncio.Event()
    calls = []
    original_open = service.open_provider
    wait = RetryPolicy.wait_for_retry

    @asynccontextmanager
    async def tracked(**kwargs):
        try:
            async with original_open(**kwargs) as provider:
                yield provider
        finally:
            closed.set()

    async def block(delay):
        waiting.set()
        await asyncio.Event().wait()

    async def backoff(self, error, attempt):
        return await wait(replace(self, sleep=block), error, attempt)

    async def complete(self, messages):
        calls.append(messages)
        if phase == "provider":
            await block(0)
        raise AIProviderError(category=ProviderFailure.NETWORK, safe_to_retry=True)

    monkeypatch.setattr(service, "open_provider", tracked)
    monkeypatch.setattr(SummaryMockProvider, "complete", complete)
    monkeypatch.setattr(RetryPolicy, "wait_for_retry", backoff)
    async with session_factory() as session:
        task = asyncio.create_task(generate(session, case))
        await asyncio.wait_for(waiting.wait(), 5)
        assert not session.in_transaction()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert closed.is_set() and len(calls) == 1
        assert await session.scalar(select(CaseSummary.id)) is None


async def test_existing_target_guard_checks_original_snapshot(session_factory, case):
    async with session_factory() as session:
        original = await generate(session, case)
        async with session.begin():
            source = await repository.source(session, case.id)

        async def validate(target):
            async with session.begin():
                await service.revalidate_generation(
                    session,
                    case.id,
                    case.assigned_agent_id,
                    assignment_version=case.assignment_version,
                    source=source,
                    expected_summary=target,
                )

        await validate(original)
        with pytest.raises(AppException) as missing:
            await validate(original.model_copy(update={"id": uuid4()}))
        assert missing.value.code == "SUMMARY_NOT_FOUND"
        with pytest.raises(AppException) as transitioned:
            await validate(original.model_copy(update={"status": "stale"}))
        assert transitioned.value.code == "SUMMARY_VERSION_CONFLICT"
        async with session_factory() as writer:
            edited = await service.mutate_summary(
                writer,
                case.id,
                case.assigned_agent_id,
                SummaryPatch(expected_version=1, item_specifications="کیف چرمی"),
            )
        with pytest.raises(AppException) as conflict:
            await validate(original)
        assert conflict.value.code == "SUMMARY_VERSION_CONFLICT"
        assert await service.get_summary(session, case.id, case.assigned_agent_id) == edited


@pytest.mark.parametrize("outcome", ["timeout", "new_message", "competing_generation"])
async def test_regeneration_rechecks_before_append(session_factory, case, monkeypatch, outcome):
    async with session_factory() as session:
        await generate(session, case)
        previous = await service.mutate_summary(
            session,
            case.id,
            case.assigned_agent_id,
            SummaryReview(expected_version=1, decision="rejected"),
        )
        complete = SummaryMockProvider.complete
        calls = 0

        async def regenerate(db):
            return await service.create_summary(
                db, case.id, case.assigned_agent_id, expected_version=2
            )

        async def delayed(self, messages):
            nonlocal calls
            calls += 1
            if calls == 1:
                assert not session.in_transaction()
                if outcome == "timeout":
                    raise AITimeoutError()
                async with session_factory() as other:
                    if outcome == "new_message":
                        async with other.begin():
                            other.add(
                                Message(
                                    case_id=case.id,
                                    sender_id=case.passenger_id,
                                    role="passenger",
                                    content="سگک بند شکسته بود.",
                                )
                            )
                    else:
                        winner = await regenerate(other)
                        assert winner.version == 3
            return await complete(self, messages)

        monkeypatch.setattr(SummaryMockProvider, "complete", delayed)
        with pytest.raises(AppException) as caught:
            await regenerate(session)
        assert (
            caught.value.code
            == {
                "timeout": "AI_TIMEOUT",
                "new_message": "SUMMARY_SOURCE_CHANGED",
                "competing_generation": "SUMMARY_VERSION_CONFLICT",
            }[outcome]
        )
        assert not session.in_transaction()
        rows = (await session.scalars(select(CaseSummary).order_by(CaseSummary.version))).all()
        assert repository.deserialize(rows[0]) == previous
        assert len(rows) == (2 if outcome == "competing_generation" else 1)
