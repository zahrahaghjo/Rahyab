"""Internal optimistic updates with real sessions and a file-backed SQLite database."""

import asyncio
import json
from uuid import uuid4

import pytest
import pytest_asyncio
from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.exceptions import AppException
from app.database.base import Base
from app.models import Case, CaseSummary, Message, Trip, User, Vehicle
from app.modules.summaries import repository, service
from app.modules.summaries.schemas import DraftUpdate


@pytest_asyncio.fixture
async def session_factory(tmp_path):
    # Independent connections for concurrent writers, unlike the in-memory StaticPool.
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'drafts.db'}")
    try:
        async with engine.begin() as conn:
            tables = [m.__table__ for m in (User, Trip, Vehicle, Case, Message, CaseSummary)]
            await conn.run_sync(Base.metadata.create_all, tables=tables)
        yield async_sessionmaker(engine, expire_on_commit=False)
    finally:
        await engine.dispose()


@pytest_asyncio.fixture
async def draft(session_factory, accounts_and_trips, monkeypatch):
    monkeypatch.setenv("LLM_MODE", "mock")
    ids = accounts_and_trips
    agent_id = ids["agent_id"]
    async with session_factory.begin() as session:
        case = Case(
            passenger_id=ids["passenger_a_id"],
            trip_id=ids["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Lost bag",
            status="in_progress",
            assigned_agent_id=agent_id,
            assignment_version=12,
            revision=35,
        )
        session.add(case)
        await session.flush()
        session.add(
            Message(
                case_id=case.id,
                sender_id=case.passenger_id,
                role="passenger",
                content="کیف با بند راه‌راه جا مانده است.",
            )
        )
    async with session_factory() as session:
        initial = await service.create_summary(session, case.id, agent_id)
    return initial, agent_id


def change(version, description="کیف سبز"):
    return DraftUpdate(
        expected_version=version,
        item_specifications=description,
        missing_information="محل دقیق نامشخص است.",
        suggested_question="کیف کجا بود؟",
    )


@pytest.mark.parametrize("value", [0, -1, True, False, 1.0, 1.5, "1", "invalid", None])
def test_version_is_strictly_positive_integer(value):
    with pytest.raises(ValidationError):
        change(value)


def test_required_token_and_no_protected_fields():
    values = change(1).model_dump()
    with pytest.raises(ValidationError):
        DraftUpdate.model_validate({k: v for k, v in values.items() if k != "expected_version"})
    for key in (
        "id",
        "case_id",
        "version",
        "created_by_id",
        "created_at",
        "updated_at",
        "status",
        "reviewed_by_id",
        "reviewed_at",
        "source_message_count",
        "content",
    ):
        with pytest.raises(ValidationError):
            DraftUpdate.model_validate({**values, key: 1})


@pytest.mark.asyncio
async def test_sequential_changes_sync_cached_row_and_preserve_metadata(session_factory, draft):
    original, agent = draft
    assert original.version == 1
    async with session_factory() as session:
        for _ in range(2):
            assert await service.get_summary(session, original.case_id, agent) == original
        row = await session.get(CaseSummary, original.id)  # Auth also uses autobegin.
        for version, description in [(1, "کیف سبز"), (2, "کیف خاکستری")]:
            result = await service.update_draft(
                session, original.case_id, original.id, agent, change(version, description)
            )
            assert row.version == result.version == version + 1
            assert result.item_specifications == description
            assert json.loads(row.content) == {
                "item_specifications": description,
                "missing_information": result.missing_information,
            }
            assert row.suggested_question == result.suggested_question == "کیف کجا بود؟"
            assert row.created_by_id == agent and row.created_at == original.created_at
            assert row.source_message_count == original.source_message_count
            assert row.status == "draft" and row.reviewed_by_id is None and row.reviewed_at is None
            await session.commit()
    async with session_factory() as session:
        with pytest.raises(AppException) as duplicate:
            await service.create_summary(session, original.case_id, agent)
        assert duplicate.value.code == "SUMMARY_ALREADY_EXISTS"
        for _ in range(2):
            assert await service.get_summary(session, original.case_id, agent) == result
        case = await session.get(Case, original.case_id)
        assert (case.assignment_version, case.revision) == (12, 35)


@pytest.mark.asyncio
async def test_repeated_stale_and_future_conflicts_leave_session_usable(session_factory, draft):
    original, agent = draft
    async with session_factory.begin() as session:
        winner = await service.update_draft(
            session, original.case_id, original.id, agent, change(1)
        )
        for expected in [1, 1, 3, 10**30]:
            with pytest.raises(AppException) as caught:
                await service.update_draft(
                    session, original.case_id, original.id, agent, change(expected, "محرمانه")
                )
            error = caught.value
            assert (error.status_code, error.code, error.details) == (
                409,
                "SUMMARY_VERSION_CONFLICT",
                None,
            )
            assert "محرمانه" not in str(error)
            assert await session.scalar(select(CaseSummary.version)) == 2
    async with session_factory() as session:
        assert await service.get_summary(session, original.case_id, agent) == winner


@pytest.mark.asyncio
async def test_legacy_zero_is_read_only_even_with_forged_input(session_factory, draft):
    original, agent = draft
    async with session_factory.begin() as session:
        row = await session.get(CaseSummary, original.id)
        row.version = 0
    async with session_factory() as session:
        assert (await service.get_summary(session, original.case_id, agent)).version == 0
        with pytest.raises(ValidationError):
            await service.update_draft(
                session,
                original.case_id,
                original.id,
                agent,
                change(1).model_copy(update={"expected_version": False}),
            )
        with pytest.raises(AppException) as caught:
            await service.update_draft(session, original.case_id, original.id, agent, change(1))
        assert caught.value.code == "SUMMARY_INCOMPATIBLE"
        assert await session.scalar(select(CaseSummary.version)) == 0


@pytest.mark.asyncio
async def test_case_actor_and_target_checks_precede_version_conflicts(session_factory, draft):
    original, agent = draft
    async with session_factory.begin() as session:
        case = await session.get(Case, original.case_id)
        admin = User(role="admin", username="admin", password_hash="unused")
        other = User(role="agent", username="other", password_hash="unused")
        empty = Case(
            passenger_id=case.passenger_id,
            trip_id=case.trip_id,
            assigned_agent_id=agent,
            status="in_progress",
            description="empty",
            item_type="bag",
        )
        session.add_all([admin, other, empty])
        await session.flush()
    async with session_factory.begin() as session:
        for case_id, actor, target, code in [
            (uuid4(), agent, original.id, "CASE_NOT_FOUND"),
            (empty.id, agent, original.id, "SUMMARY_NOT_FOUND"),
            (case.id, agent, uuid4(), "SUMMARY_NOT_FOUND"),
            (case.id, case.passenger_id, original.id, "CASE_NOT_FOUND"),
            (case.id, admin.id, original.id, "CASE_NOT_FOUND"),
            (case.id, other.id, original.id, "CASE_NOT_FOUND"),
            (case.id, other.id, uuid4(), "CASE_NOT_FOUND"),
        ]:
            with pytest.raises(AppException) as caught:
                await service.update_draft(session, case_id, target, actor, change(2))
            assert (caught.value.status_code, caught.value.code) == (404, code)
    async with session_factory.begin() as session:
        current = await session.get(Case, case.id)
        current.assigned_agent_id = other.id
    async with session_factory.begin() as session:
        with pytest.raises(AppException) as caught:
            await service.update_draft(session, case.id, original.id, agent, change(1))
        assert caught.value.status_code == 404
        assert await session.scalar(select(CaseSummary.version)) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["passenger", "admin"])
async def test_role_rechecked_even_if_assigned(session_factory, draft, role):
    original, agent = draft
    async with session_factory.begin() as session:
        user = await session.get(User, agent)
        user.role = role
    async with session_factory.begin() as session:
        with pytest.raises(AppException) as caught:
            await service.update_draft(session, original.case_id, original.id, agent, change(1))
        assert caught.value.status_code == 403
        assert await session.scalar(select(CaseSummary.version)) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["stale", "approved", "rejected"])
async def test_non_draft_is_preserved(session_factory, draft, status):
    original, agent = draft
    async with session_factory.begin() as session:
        row = await session.get(CaseSummary, original.id)
        row.status = status
    async with session_factory.begin() as session:
        with pytest.raises(AppException) as caught:
            await service.update_draft(session, original.case_id, original.id, agent, change(1))
        assert caught.value.code == "SUMMARY_NOT_EDITABLE"
        assert await session.scalar(select(CaseSummary.status)) == status
        assert await session.scalar(select(CaseSummary.version)) == 1


@pytest.mark.asyncio
async def test_outer_rollback_and_database_failure(session_factory, draft, caplog):
    original, agent = draft
    async with session_factory() as session:
        user = await session.get(User, agent)
        user.username = "pending"
        await service.update_draft(session, original.case_id, original.id, agent, change(1))
        assert user in session.dirty
        await session.rollback()
        assert await service.get_summary(session, original.case_id, agent) == original
        async with session.begin():
            await session.execute(
                text("""
                CREATE TRIGGER reject_update AFTER UPDATE ON case_summaries
                BEGIN SELECT RAISE(ABORT, 'secret-storage-error'); END
            """)
            )
        with pytest.raises(AppException) as caught:
            async with session.begin():
                await service.update_draft(session, original.case_id, original.id, agent, change(1))
        assert caught.value.code == "SUMMARY_STORAGE_ERROR"
        assert "secret-storage-error" not in str(caught.value) + caplog.text
        assert await service.get_summary(session, original.case_id, agent) == original


@pytest.mark.asyncio
async def test_two_independent_sqlite_writers(session_factory, draft, monkeypatch):
    original, agent = draft
    barrier = asyncio.Barrier(2)

    # Force both readers past the preliminary version check before either UPDATE.
    update = repository.update_draft

    async def synchronized_update(*args):
        await barrier.wait()
        return await update(*args)

    monkeypatch.setattr(repository, "update_draft", synchronized_update)

    async def writer(description):
        async with session_factory.begin() as session:
            try:
                return await service.update_draft(
                    session, original.case_id, original.id, agent, change(1, description)
                )
            except AppException as error:
                assert error.status_code == 409 and error.code == "SUMMARY_VERSION_CONFLICT"
                return None

    results = await asyncio.wait_for(asyncio.gather(writer("کیف آبی"), writer("کیف سبز")), 10)
    (winner,) = [r for r in results if r is not None]
    assert winner.version == 2
    async with session_factory() as session:
        assert await service.get_summary(session, original.case_id, agent) == winner


@pytest.mark.asyncio
async def test_pending_summary_edit_is_not_discarded_on_refresh(session_factory, draft):
    original, agent = draft
    async with session_factory() as session:
        row = await session.get(CaseSummary, original.id)
        row.suggested_question = "رنگ بند چه بود؟"
        with pytest.raises(AppException) as caught:
            await service.update_draft(session, original.case_id, original.id, agent, change(1))
        assert caught.value.code == "SUMMARY_VERSION_CONFLICT"
        assert row.suggested_question == "رنگ بند چه بود؟"
        await session.rollback()
        assert await service.get_summary(session, original.case_id, agent) == original
