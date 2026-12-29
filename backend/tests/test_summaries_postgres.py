"""Competing writes require a dedicated PostgreSQL TEST_DATABASE_URL."""

import asyncio
import os
from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateSchema, DropSchema

from app.ai.mock_provider import SummaryMockProvider
from app.core.exceptions import AppException
from app.database.base import Base
from app.models import Case, CaseSummary, Message
from app.modules.summaries.service import create_summary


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


@pytest.mark.asyncio
async def test_two_generations_only_one_draft(session_factory, accounts_and_trips, monkeypatch):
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
