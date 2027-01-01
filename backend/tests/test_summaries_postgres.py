"""Competing writes require a dedicated PostgreSQL TEST_DATABASE_URL."""

import asyncio
import os
import re
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateSchema, DropSchema

from app.ai.exceptions import AITimeoutError
from app.ai.mock_provider import SummaryMockProvider
from app.core.exceptions import AppException
from app.database.base import Base
from app.models import Case, CaseSummary, FoundItem, FoundReport, Message
from app.modules.summaries.schemas import DraftUpdate
from app.modules.summaries.service import create_summary, get_summary, update_draft


@pytest_asyncio.fixture
async def session_factory():
    url = os.getenv("TEST_DATABASE_URL")
    if not url or not url.startswith("postgresql+asyncpg://"):
        pytest.skip("Set TEST_DATABASE_URL to an isolated postgresql+asyncpg test database")
    schema = "summary_test_" + uuid4().hex
    engine = create_async_engine(url, execution_options={"schema_translate_map": {None: schema}})
    try:
        async with engine.begin() as conn:
            await conn.execute(CreateSchema(schema))
            await conn.run_sync(Base.metadata.create_all)
        try:
            yield async_sessionmaker(engine, expire_on_commit=False)
        finally:
            async with engine.begin() as conn:
                await conn.execute(DropSchema(schema, cascade=True))
    finally:
        await engine.dispose()


@pytest_asyncio.fixture
async def assigned_case(session_factory, accounts_and_trips, monkeypatch):
    monkeypatch.setenv("LLM_MODE", "mock")
    ids = accounts_and_trips
    agent_id = ids["agent_id"]
    async with session_factory.begin() as session:
        case = Case(
            passenger_id=ids["passenger_a_id"],
            trip_id=ids["passenger_a_shared_trip_id"],
            assigned_agent_id=agent_id,
            status="in_progress",
            item_type="bag",
            description="Lost bag",
        )
        session.add(case)
        await session.flush()
        session.add(
            Message(
                case_id=case.id,
                sender_id=case.passenger_id,
                role="passenger",
                content="کیفم جا ماند.",
            )
        )

    return case, agent_id


@pytest.mark.asyncio
async def test_two_generations_only_one_draft(session_factory, assigned_case, monkeypatch):
    case, agent_id = assigned_case
    barrier = asyncio.Barrier(2)
    complete = SummaryMockProvider.complete

    async def synchronized(self, messages):
        await barrier.wait()
        return await complete(self, messages)

    monkeypatch.setattr(SummaryMockProvider, "complete", synchronized)

    async def generate():
        async with session_factory() as session:
            try:
                return await create_summary(session, case.id, agent_id)
            except AppException as error:
                assert error.status_code == 409 and error.code == "SUMMARY_ALREADY_EXISTS"
                return None

    results = await asyncio.wait_for(asyncio.gather(generate(), generate()), timeout=10)
    (winner,) = [result for result in results if result is not None]
    async with session_factory() as session:
        assert (await session.scalars(select(CaseSummary.id))).one() == winner.id


@pytest.mark.asyncio
async def test_two_updates_from_same_version(session_factory, assigned_case):
    case, agent_id = assigned_case
    async with session_factory() as session:
        draft = await create_summary(session, case.id, agent_id)

    barrier = asyncio.Barrier(2)

    async def writer(description):
        change = DraftUpdate(
            expected_version=draft.version,
            item_specifications=description,
            missing_information=draft.missing_information,
            suggested_question=draft.suggested_question,
        )
        async with session_factory.begin() as session:
            await session.connection()
            await barrier.wait()
            try:
                return await update_draft(session, case.id, draft.id, agent_id, change)
            except AppException as error:
                assert error.status_code == 409 and error.code == "SUMMARY_VERSION_CONFLICT"
                return None

    results = await asyncio.wait_for(asyncio.gather(writer("کیف قرمز"), writer("کیف آبی")), 10)
    (winner,) = [result for result in results if result is not None]
    assert winner.version == 2
    async with session_factory() as session:
        assert await get_summary(session, case.id, agent_id) == winner


@pytest.mark.asyncio
async def test_delayed_generation_releases_locks_and_preserves_edit(
    session_factory, assigned_case, monkeypatch
):
    case, agent_id = assigned_case
    started, release = asyncio.Event(), asyncio.Event()
    complete = SummaryMockProvider.complete

    async def delayed(self, messages):
        if not started.is_set():
            started.set()
            await release.wait()
        return await complete(self, messages)

    monkeypatch.setattr(SummaryMockProvider, "complete", delayed)
    async with session_factory() as first, session_factory() as second:
        pending = asyncio.create_task(create_summary(first, case.id, agent_id))
        try:
            await asyncio.wait_for(started.wait(), 5)
            # NOWAIT fails immediately if the snapshot still holds shared locks.
            async with second.begin():
                for model, predicate in (
                    (Case, Case.id == case.id),
                    (Message, Message.case_id == case.id),
                ):
                    locked = await second.scalar(
                        select(model.id).where(predicate).with_for_update(nowait=True)
                    )
                    assert locked is not None
            draft = await create_summary(second, case.id, agent_id)
            async with second.begin():
                edited = await update_draft(
                    second,
                    case.id,
                    draft.id,
                    agent_id,
                    DraftUpdate(
                        expected_version=draft.version,
                        item_specifications="کیف سبز با بند فلزی",
                        missing_information=draft.missing_information,
                        suggested_question=draft.suggested_question,
                    ),
                )
        finally:
            release.set()
            await asyncio.gather(pending, return_exceptions=True)
        with pytest.raises(AppException) as caught:
            await pending
        assert caught.value.code == "SUMMARY_ALREADY_EXISTS"
        assert await get_summary(first, case.id, agent_id) == edited
        assert (await first.scalars(select(CaseSummary.id))).one() == draft.id


REPORT = "کیس مشکی هندزفری‌ام روی صندلی عقب جا مونده. یه بند پارچه‌ای کوتاه هم داره."
CORRECTION = "عکسش رو پیدا کردم. رنگ کیس رو اشتباه گفتم، سرمه‌ایه."


def estimate(text):
    return sum((len(piece) + 3) // 4 for piece in re.findall(r"\w+|[^\w\s]", text))


async def test_long_report_correction_timeout_and_retry(
    session_factory, assigned_case, monkeypatch
):
    case, agent = assigned_case
    calls = []
    complete = SummaryMockProvider.complete

    async def record(self, messages):
        calls.append(messages)
        if len(calls) == 2:
            raise AITimeoutError()
        return await complete(self, messages)

    monkeypatch.setattr(SummaryMockProvider, "complete", record)
    async with session_factory.begin() as db:
        original = (await db.scalars(select(Message))).one()
        original.content = REPORT
        filler = "لطفاً پیگیری کنید. " * 60
        assert estimate(filler) > 180
        db.add(
            Message(
                case_id=case.id,
                sender_id=case.passenger_id,
                role="passenger",
                content=filler,
                created_at=original.created_at + timedelta(microseconds=1),
            )
        )
    async with session_factory() as db:
        first = await create_summary(db, case.id, agent)
        assert "مشکی" in first.item_specifications
        async with db.begin():
            db.add(
                Message(
                    case_id=case.id,
                    sender_id=case.passenger_id,
                    role="passenger",
                    content=CORRECTION,
                    created_at=datetime.now(timezone.utc),
                )
            )
        assert (await get_summary(db, case.id, agent)).is_stale
        with pytest.raises(AppException) as error:
            await create_summary(db, case.id, agent, expected_version=first.version)
        assert error.value.code == "AI_TIMEOUT"
        assert (await get_summary(db, case.id, agent)).id == first.id
        fresh = await create_summary(db, case.id, agent, expected_version=first.version)
    assert len(calls) == 3 and calls[1] == calls[2]
    for messages in calls:
        assert messages[0].role == "system"
        assert 3 + sum(4 + estimate(m.content) for m in messages) <= 180
        assert any("بند پارچه‌ای کوتاه" in m.content for m in messages[1:])
    assert CORRECTION in calls[-1][-1].content
    current = fresh.item_specifications.splitlines()[0]
    assert "سرمه‌ای" in current and "مشکی" not in current
    assert "بند پارچه‌ای کوتاه" in fresh.item_specifications
    assert fresh.missing_information and fresh.suggested_question.count("؟") == 1


async def test_correction_during_generation(session_factory, assigned_case, monkeypatch):
    case, agent = assigned_case
    complete = SummaryMockProvider.complete

    async def delayed(self, messages):
        async with session_factory.begin() as db:
            db.add(
                Message(
                    case_id=case.id,
                    sender_id=case.passenger_id,
                    role="passenger",
                    content=CORRECTION,
                )
            )
        return await complete(self, messages)

    async with session_factory() as db:
        with monkeypatch.context() as patch:
            patch.setattr(SummaryMockProvider, "complete", delayed)
            with pytest.raises(AppException) as error:
                await asyncio.wait_for(create_summary(db, case.id, agent), 5)
            assert error.value.code == "SUMMARY_SOURCE_CHANGED"
        async def verify_correction(self, messages):
            assert CORRECTION in messages[-1].content
            return await complete(self, messages)

        monkeypatch.setattr(SummaryMockProvider, "complete", verify_correction)
        fresh = await create_summary(db, case.id, agent)
        assert fresh.version == 1 and not fresh.is_stale
        assert "سرمه‌ای" in fresh.item_specifications and "مشکی" not in fresh.item_specifications


async def test_concurrent_case_privacy(
    session_factory, assigned_case, accounts_and_trips, monkeypatch
):
    first, agent = assigned_case
    async with session_factory.begin() as db:
        second = Case(
            passenger_id=accounts_and_trips["passenger_b_id"],
            trip_id=accounts_and_trips["passenger_b_shared_trip_id"],
            assigned_agent_id=agent,
            status="in_progress",
            item_type="phone",
            description="metadata-secret",
        )
        fields = dict(
            vehicle_id=accounts_and_trips["shared_vehicle_id"],
            item_type="bag",
            description="driver-secret",
            location="rear",
            found_at=datetime.now(timezone.utc),
        )
        item = FoundItem(**fields, private_marker="marker-secret")
        db.add_all([second, item])
        await db.flush()
        db.add(FoundReport(**fields, tracking_code="F-730091", found_item_id=item.id))
        db.add(
            Message(
                case_id=first.id,
                role="agent",
                sender_id=agent,
                visibility="internal",
                content="note-secret",
            )
        )
        db.add(
            Message(
                case_id=second.id,
                role="passenger",
                sender_id=second.passenger_id,
                content="گوشی سفید",
            )
        )

    barrier = asyncio.Barrier(2)
    complete = SummaryMockProvider.complete

    async def synchronized(self, messages):
        await barrier.wait()
        payload = " ".join(m.content for m in messages)
        assert "secret" not in payload
        assert ("گوشی سفید" in payload) != ("کیفم" in payload)
        return await complete(self, messages)

    monkeypatch.setattr(SummaryMockProvider, "complete", synchronized)
    async with session_factory() as a, session_factory() as b:
        one, two = await asyncio.wait_for(
            asyncio.gather(create_summary(a, first.id, agent), create_summary(b, second.id, agent)),
            10,
        )
        assert "کیفم" in one.item_specifications and "گوشی سفید" in two.item_specifications


async def test_passenger_followup_stales_summary_once(client, assigned_case):
    case, _ = assigned_case
    root = f"/api/v1/cases/{case.id}"
    url = root + "/chat/messages"
    body = {"client_message_id": str(uuid4()), "content": CORRECTION}

    async def login(name):
        result = await client.post(
            "/api/v1/auth/login", json={"username": name, "password": name + "-password"}
        )
        assert result.status_code == 200

    await login("agent-a")
    assert (await client.post(root + "/summary")).status_code == 201
    assert (await client.post(url, json=body)).status_code == 403
    await login("passenger-b")
    assert (await client.post(url, json=body)).status_code == 404
    await login("passenger-a")
    assert (await client.get(root + "/summary")).status_code == 403
    sent = await client.post(url, json=body)
    assert sent.status_code == 200
    assert (await client.post(url, json=body)).json() == sent.json()
    assert (await client.post(url, json={**body, "content": "different"})).status_code == 409
    await login("agent-a")
    assert (await client.get(root + "/summary")).json()["is_stale"]
    history = (await client.get(root + "/support/messages")).json()
    assert history["total"] == 2 and history["items"][0]["content"] == CORRECTION
