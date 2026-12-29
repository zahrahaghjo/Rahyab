"""Isolated summary HTTP mutations using real Auth and independent database sessions."""

import asyncio
import os
from datetime import datetime, timezone
from uuid import uuid4

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateSchema, DropSchema

from app.core.config import settings
from app.core.exceptions import AppException
from app.database.base import Base
from app.database.session import get_session
from app.main import create_app
from app.models import Case, CaseSummary, Message, Trip, User, Vehicle
from app.modules.auth.security import create_access_token
from app.modules.summaries import repository, service
from app.modules.summaries.router import router

pytestmark = pytest.mark.asyncio
EDIT = {"item_specifications": "کیف سرمه‌ای با بند فلزی"}
FULL = {**EDIT, "missing_information": "محل دقیق نامشخص است.", "suggested_question": "کیف کجا بود؟"}
APPROVE = {"decision": "approved"}
REJECT = {"decision": "rejected"}
ORIGIN = "http://localhost:5173"


@pytest_asyncio.fixture
async def session_factory(request, tmp_path):
    # A file gives competing SQLite requests independent connections.
    postgres = getattr(request, "param", "sqlite") == "postgres"
    if postgres:
        url = os.getenv("TEST_DATABASE_URL")
        if not url or not url.startswith("postgresql+asyncpg://"):
            pytest.skip("Requires isolated PostgreSQL TEST_DATABASE_URL")
        schema = "summary_review_" + uuid4().hex
        engine = create_async_engine(
            url, execution_options={"schema_translate_map": {None: schema}}
        )
    else:
        engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'review.db'}")
    try:
        async with engine.begin() as conn:
            if postgres:
                await conn.execute(CreateSchema(schema))
            tables = [m.__table__ for m in (User, Vehicle, Trip, Case, Message, CaseSummary)]
            await conn.run_sync(Base.metadata.create_all, tables=tables)
        try:
            yield async_sessionmaker(engine, expire_on_commit=False)
        finally:
            if postgres:
                async with engine.begin() as conn:
                    await conn.execute(DropSchema(schema, cascade=True))
    finally:
        await engine.dispose()


def authenticate(client, user_id):
    client.cookies.clear()
    client.cookies.set(settings.auth_cookie_name, create_access_token(user_id))


@pytest_asyncio.fixture
async def api(session_factory, accounts_and_trips, monkeypatch):
    monkeypatch.setenv("LLM_MODE", "mock")
    ids = accounts_and_trips
    async with session_factory.begin() as session:
        case = Case(
            passenger_id=ids["passenger_a_id"],
            trip_id=ids["passenger_a_shared_trip_id"],
            assigned_agent_id=ids["agent_id"],
            status="in_progress",
            item_type="bag",
            description="Private case description",
            revision=8,
            assignment_version=4,
        )
        other = User(username="second", password_hash="unused", role="agent")
        admin = User(username="admin", password_hash="unused", role="admin")
        session.add_all([case, other, admin])
        await session.flush()
        session.add(
            Message(
                case_id=case.id,
                sender_id=case.passenger_id,
                role="passenger",
                content="کیف سرمه‌ای در خودرو مانده است.",
            )
        )
    app = create_app()
    app.include_router(router, prefix="/api/v1")

    async def override_session():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_session] = override_session
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test", headers={"Origin": ORIGIN}
    ) as client:
        authenticate(client, case.assigned_agent_id)
        yield client, f"/api/v1/cases/{case.id}/summary", case, other.id, admin.id


@pytest_asyncio.fixture
async def initial(api, monkeypatch):
    client, url, *_ = api
    created = await client.post(url, json={})
    assert created.status_code == 201
    assert created.json()["version"] == 1

    def unexpected_provider(*args, **kwargs):
        pytest.fail("A summary mutation opened a provider")

    monkeypatch.setattr(service, "open_provider", unexpected_provider)
    return created.json()


def error(response, status, code):
    assert response.status_code == status, response.text
    assert response.json()["error"]["code"] == code


async def submit(client, url, fields, version=1):
    body = {"expected_version": version, **fields}
    if "decision" in fields:
        return await client.post(url + "/review", json=body)
    return await client.patch(url, json=body)


async def test_offline_edit_approve_and_replay(api, initial, session_factory):
    client, url, case, *_ = api
    assert (await client.get(url)).json() == initial
    edit = await submit(client, url, EDIT)
    assert edit.status_code == 200 and edit.headers["cache-control"] == "no-store"
    draft = edit.json()
    assert draft == {**initial, **EDIT, "version": 2, "updated_at": draft["updated_at"]}
    approved = await submit(client, url, APPROVE, 2)
    assert approved.status_code == 200 and approved.headers["cache-control"] == "no-store"
    final = approved.json()
    assert final == {
        **draft,
        "version": 3,
        "status": "approved",
        "updated_at": final["updated_at"],
        "reviewed_at": final["reviewed_at"],
    }
    assert final["reviewed_at"]
    assert (await client.get(url)).json() == final
    error(await submit(client, url, FULL), 409, "SUMMARY_VERSION_CONFLICT")
    assert (await client.get(url)).json() == final
    async with session_factory() as session:
        row = await session.get(Case, case.id)
        assert (row.revision, row.assignment_version) == (8, 4)


async def test_full_unicode_edit_noop_and_conflicts(api, initial, session_factory):
    client, url, case, *_ = api
    response = await submit(client, url, FULL)
    assert response.status_code == 200
    updated = response.json()
    assert updated == {**initial, **FULL, "updated_at": updated["updated_at"], "version": 2}
    noop = await submit(client, url, EDIT, 2)
    assert noop.status_code == 200 and noop.json() == updated
    for fields in (EDIT, APPROVE, REJECT):
        error(await submit(client, url, fields), 409, "SUMMARY_VERSION_CONFLICT")
    async with session_factory() as session:
        row = await session.scalar(select(CaseSummary))
        assert EDIT["item_specifications"] in row.content
        assert row.created_by_id == case.assigned_agent_id and row.reviewed_by_id is None
    assert (await client.get(url)).json() == updated


@pytest.mark.parametrize("decision", ["approved", "rejected"])
async def test_review_after_handoff_is_final(api, initial, session_factory, decision):
    client, url, case, other, _ = api
    async with session_factory.begin() as session:
        row = await session.get(Case, case.id)
        row.assigned_agent_id = other
        row.assignment_version += 1
    authenticate(client, other)
    start = datetime.now(timezone.utc)
    result = await submit(client, url, {"decision": decision})
    assert result.status_code == 200
    final = result.json()
    timestamp = datetime.fromisoformat(final["reviewed_at"])
    assert start <= timestamp <= datetime.now(timezone.utc)
    assert timestamp.utcoffset().total_seconds() == 0
    assert final == {
        **initial,
        "version": 2,
        "status": decision,
        "updated_at": final["updated_at"],
        "reviewed_at": final["reviewed_at"],
    }
    for fields in (APPROVE, REJECT, EDIT):
        error(await submit(client, url, fields, 2), 409, "SUMMARY_NOT_EDITABLE")
    assert (await client.get(url)).json() == final
    async with session_factory() as session:
        summary = await session.scalar(select(CaseSummary))
        assert summary.created_by_id == case.assigned_agent_id
        assert summary.reviewed_by_id == other
        assert summary.reviewed_at.replace(tzinfo=timezone.utc) == timestamp


async def test_stale_is_read_only(api, initial, session_factory):
    client, url, *_ = api
    async with session_factory.begin() as session:
        row = await session.scalar(select(CaseSummary))
        row.status = "stale"
        await session.flush()
        await session.refresh(row)
    for fields in (APPROVE, REJECT, EDIT):
        error(await submit(client, url, fields), 409, "SUMMARY_NOT_EDITABLE")
    assert (await client.get(url)).json() == {
        **initial,
        "status": "stale",
        "is_stale": True,
        "updated_at": row.updated_at.isoformat(),
    }


async def test_strict_request_bodies(api, initial):
    client, url, *_ = api
    for method, path, valid in ((client.patch, url, EDIT), (client.post, url + "/review", APPROVE)):
        for body in ({}, valid, {"expected_version": 1}):
            error(await method(path, json=body), 422, "VALIDATION_ERROR")
        for version in (0, -1, None, True, "1", 1.0):
            error(
                await method(path, json={**valid, "expected_version": version}),
                422,
                "VALIDATION_ERROR",
            )
        for key in (
            "id",
            "case_id",
            "version",
            "status",
            "content",
            "created_by_id",
            "reviewed_by_id",
            "reviewed_at",
            "created_at",
            "updated_at",
            "source_message_count",
            "unknown",
        ):
            error(
                await method(path, json={**valid, "expected_version": 1, key: "private-value"}),
                422,
                "VALIDATION_ERROR",
            )
    for key in FULL:
        for value in (None, "", " \t\n", False, 1, {}, []):
            error(await submit(client, url, {**FULL, key: value}), 422, "VALIDATION_ERROR")
    for value in ("approve", "draft", "APPROVED", "rejected ", None, 1, True, []):
        error(await submit(client, url, {"decision": value}), 422, "VALIDATION_ERROR")
    assert (await client.get(url)).json() == initial


async def test_access_checks_before_summary_lookup(api, session_factory):
    client, url, case, other, admin = api

    async def denied(status, code, path=url):
        for fields in (APPROVE, EDIT):
            error(await submit(client, path, fields), status, code)

    await denied(404, "SUMMARY_NOT_FOUND")
    await denied(404, "CASE_NOT_FOUND", f"/api/v1/cases/{uuid4()}/summary")
    del client.headers["origin"]
    await denied(403, "CSRF_VALIDATION_FAILED")
    client.headers["origin"] = "https://invalid.example"
    await denied(403, "CSRF_VALIDATION_FAILED")
    client.headers["origin"] = ORIGIN
    client.cookies.clear()
    await denied(401, "UNAUTHORIZED")
    client.cookies.set(settings.auth_cookie_name, "invalid")
    await denied(401, "UNAUTHORIZED")
    for user in (case.passenger_id, admin):
        authenticate(client, user)
        await denied(403, "FORBIDDEN")
    authenticate(client, other)
    await denied(404, "CASE_NOT_FOUND")
    authenticate(client, case.assigned_agent_id)
    async with session_factory.begin() as session:
        row = await session.get(Case, case.id)
        row.assigned_agent_id = None
    await denied(404, "CASE_NOT_FOUND")


@pytest.mark.parametrize("event", ["handoff", "closure", "role"])
async def test_access_changed_after_authentication(
    api, initial, session_factory, monkeypatch, event
):
    client, url, case, other, _ = api
    authorize = service._authorize

    async def changed(*args):
        async with session_factory.begin() as session:
            row = await session.get(Case, case.id)
            if event == "handoff":
                row.assigned_agent_id = other
            elif event == "closure":
                row.status = "closed"
            else:
                agent = await session.get(User, case.assigned_agent_id)
                agent.role = "admin"
        return await authorize(*args)

    monkeypatch.setattr(service, "_authorize", changed)
    expected = {
        "handoff": (404, "CASE_NOT_FOUND"),
        "closure": (409, "SUMMARY_CASE_STATE"),
        "role": (403, "FORBIDDEN"),
    }
    for fields in (APPROVE, EDIT):
        error(await submit(client, url, fields), *expected[event])
    async with session_factory() as session:
        assert (await repository.current(session, case.id)).model_dump(mode="json") == initial


async def test_rollback_after_update(api, initial, monkeypatch):
    client, url, *_ = api
    mutate = repository._mutate_draft

    async def fail(*args, **kwargs):
        await mutate(*args, **kwargs)
        raise SQLAlchemyError("secret-storage-error")

    monkeypatch.setattr(repository, "_mutate_draft", fail)
    for fields in (FULL, REJECT):
        response = await submit(client, url, fields)
        error(response, 503, "SUMMARY_STORAGE_ERROR")
        assert "secret-storage-error" not in response.text
        assert (await client.get(url)).json() == initial


@pytest.mark.parametrize("session_factory", ["sqlite", "postgres"], indirect=True)
@pytest.mark.parametrize(
    "left,right",
    [
        (EDIT, {"missing_information": "جنس نامعلوم است."}),
        (EDIT, APPROVE),
        (APPROVE, REJECT),
        (APPROVE, APPROVE),
    ],
)
async def test_competing_mutations(api, initial, session_factory, monkeypatch, left, right):
    client, url, case, *_ = api
    barrier = asyncio.Barrier(2)
    mutate = repository._mutate_draft

    async def synchronized(*args, **kwargs):
        await barrier.wait()
        return await mutate(*args, **kwargs)

    monkeypatch.setattr(repository, "_mutate_draft", synchronized)
    operations = (left, right)
    results = await asyncio.wait_for(
        asyncio.gather(*(submit(client, url, fields) for fields in operations)), 10
    )
    assert sorted(response.status_code for response in results) == [200, 409]
    for fields, response in zip(operations, results, strict=True):
        if response.status_code == 409:
            error(response, 409, "SUMMARY_VERSION_CONFLICT")
            continue
        winner = response.json()
        expected = {**initial, "version": 2, "updated_at": winner["updated_at"]}
        if "decision" in fields:
            assert winner["reviewed_at"]
            expected.update(status=fields["decision"], reviewed_at=winner["reviewed_at"])
        else:
            expected.update(fields)
        assert winner == expected
    assert (await client.get(url)).json() == winner
    async with session_factory() as session:
        row = await session.scalar(select(CaseSummary))
        assert row.reviewed_by_id == (case.assigned_agent_id if winner["reviewed_at"] else None)


def public_message(case, role="passenger", status="completed", visibility="public"):
    return Message(
        case_id=case.id,
        role=role,
        stream_status=status,
        visibility=visibility,
        sender_id={"agent": case.assigned_agent_id, "passenger": case.passenger_id}.get(role),
        content="یک نشانهٔ دیگر روی بند کیف بود.",
    )


async def mark(session_factory, case, version=1):
    async with session_factory.begin() as session:
        summary_id = await session.scalar(
            select(CaseSummary.id).where(CaseSummary.case_id == case.id)
        )
        return await service.mark_stale(
            session, case.id, summary_id, case.assigned_agent_id, version
        )


class TestStaleDetection:
    @pytest.mark.parametrize("role", ["passenger", "agent", "assistant"])
    async def test_offline_get_and_protected_writes(self, api, initial, session_factory, role):
        client, url, case, *_ = api
        assert initial["is_stale"] is False
        assert (await client.get(url)).json() == initial
        async with session_factory.begin() as session:
            session.add(public_message(case, role))
        for _ in range(2):
            assert (await client.get(url)).json() == {**initial, "is_stale": True}
        for fields in (EDIT, APPROVE, REJECT):
            error(await submit(client, url, fields), 409, "SUMMARY_STALE")
            error(await submit(client, url, fields, 2), 409, "SUMMARY_VERSION_CONFLICT")
        async with session_factory() as session:
            row = await session.scalar(select(CaseSummary))
            assert row.status == "draft" and row.version == row.source_message_count == 1
            assert row.reviewed_at is None and row.reviewed_by_id is None
            assert repository.deserialize(row).model_dump(mode="json") == initial

    async def test_exclusions_and_stream_completion(self, api, initial, session_factory):
        client, url, case, *_ = api
        async with session_factory.begin() as session:
            other = Case(
                passenger_id=case.passenger_id,
                trip_id=case.trip_id,
                item_type="bag",
                description="Other",
            )
            session.add(other)
            await session.flush()
            streaming = public_message(case, "assistant", "streaming")
            session.add_all(
                [
                    streaming,
                    public_message(other),
                    public_message(case, "system"),
                    public_message(case, "agent", visibility="internal"),
                    public_message(case, "assistant", "failed"),
                    public_message(case, "assistant", "cancelled"),
                ]
            )
        assert (await client.get(url)).json() == initial
        assert not (await mark(session_factory, case)).is_stale
        async with session_factory.begin() as session:
            row = await session.get(Message, streaming.id)
            row.stream_status = "completed"
        assert (await client.get(url)).json() == {**initial, "is_stale": True}

    async def test_removed_source_sticky_mark_and_manual_edits(self, api, initial, session_factory):
        client, url, case, *_ = api
        edited = (await submit(client, url, FULL)).json()
        async with session_factory.begin() as session:
            await session.delete(await session.scalar(select(Message)))
        assert (await client.get(url)).json() == {**edited, "is_stale": True}
        marked = await mark(session_factory, case, 2)
        assert marked.status == "stale" and marked.is_stale and marked.version == 3
        assert marked.model_dump(mode="json") == {
            **edited,
            "status": "stale",
            "version": 3,
            "is_stale": True,
            "updated_at": marked.updated_at.isoformat(),
        }
        for _ in range(2):
            async with session_factory.begin() as session:
                session.add(public_message(case))
            assert await mark(session_factory, case, 3) == marked
            assert (await client.get(url)).json() == marked.model_dump(mode="json")
        async with session_factory() as session:
            row = await session.scalar(select(CaseSummary))
            assert row.created_by_id == case.assigned_agent_id
            assert row.source_message_count == initial["source_message_count"]

    @pytest.mark.parametrize("decision", [APPROVE, REJECT])
    async def test_preserve_review(self, api, initial, session_factory, decision):
        client, url, case, *_ = api
        final = (await submit(client, url, decision)).json()
        async with session_factory.begin() as session:
            session.add(public_message(case))
        assert (await mark(session_factory, case, 2)).model_dump(mode="json") == {
            **final,
            "is_stale": True,
        }
        assert (await client.get(url)).json() == {**final, "is_stale": True}
        error(await submit(client, url, EDIT, 2), 409, "SUMMARY_NOT_EDITABLE")
        async with session_factory() as session:
            row = await session.scalar(select(CaseSummary))
            assert row.reviewed_by_id == case.assigned_agent_id
            assert row.reviewed_at.replace(tzinfo=timezone.utc) == datetime.fromisoformat(
                final["reviewed_at"]
            )

    async def test_reassignment_and_privacy(self, api, initial, session_factory):
        client, url, case, other, admin = api
        async with session_factory.begin() as session:
            session.add(public_message(case))
            row = await session.get(Case, case.id)
            row.assigned_agent_id = other
        for actor, code, status in (
            (case.passenger_id, "FORBIDDEN", 403),
            (admin, "FORBIDDEN", 403),
            (case.assigned_agent_id, "CASE_NOT_FOUND", 404),
        ):
            authenticate(client, actor)
            for response in (await client.get(url), await submit(client, url, APPROVE)):
                error(response, status, code)
                assert "is_stale" not in response.text
        with pytest.raises(AppException) as caught:
            await mark(session_factory, case)
        assert caught.value.code == "CASE_NOT_FOUND"
        authenticate(client, other)
        assert (await client.get(url)).json() == {**initial, "is_stale": True}

    @pytest.mark.parametrize("session_factory", ["sqlite", "postgres"], indirect=True)
    async def test_concurrent_markers(self, api, initial, session_factory, monkeypatch):
        _, _, case, *_ = api
        async with session_factory.begin() as session:
            session.add(public_message(case))
        barrier = asyncio.Barrier(2)
        mutate = repository._mutate_draft

        async def synchronized(*args, **kwargs):
            await barrier.wait()
            return await mutate(*args, **kwargs)

        monkeypatch.setattr(repository, "_mutate_draft", synchronized)
        results = await asyncio.wait_for(
            asyncio.gather(
                mark(session_factory, case), mark(session_factory, case), return_exceptions=True
            ),
            10,
        )
        (conflict,) = [r for r in results if isinstance(r, AppException)]
        assert conflict.code == "SUMMARY_VERSION_CONFLICT"
        (winner,) = [r for r in results if not isinstance(r, Exception)]
        assert winner.version == 2 and winner.status == "stale"
        assert await mark(session_factory, case, 2) == winner

    @pytest.mark.parametrize("fields", [EDIT, APPROVE])
    async def test_message_committed_after_check(
        self, api, initial, session_factory, monkeypatch, fields
    ):
        # SQLite allows this interleaving without PostgreSQL's case row locks.
        client, url, case, *_ = api
        mutate = repository._mutate_draft

        async def interleave(*args, **kwargs):
            async with session_factory.begin() as session:
                session.add(public_message(case))
            return await mutate(*args, **kwargs)

        monkeypatch.setattr(repository, "_mutate_draft", interleave)
        error(await submit(client, url, fields), 409, "SUMMARY_STALE")
        assert (await client.get(url)).json() == {**initial, "is_stale": True}

    async def test_delayed_mark_cannot_replace_newer_edit(
        self, api, initial, session_factory, monkeypatch
    ):
        client, url, case, *_ = api
        async with session_factory.begin() as session:
            session.add(public_message(case))
        mark_snapshot = repository.mark_stale

        async def interleave(session, snapshot):
            assert snapshot.is_stale
            async with session_factory.begin() as writer:
                rows = (await writer.scalars(select(Message))).all()
                await writer.delete(
                    next(m for m in rows if m.content == public_message(case).content)
                )
            response = await submit(client, url, EDIT)
            assert response.status_code == 200
            async with session_factory.begin() as writer:
                writer.add(public_message(case))
            return await mark_snapshot(session, snapshot)

        monkeypatch.setattr(repository, "mark_stale", interleave)
        with pytest.raises(AppException) as caught:
            await mark(session_factory, case)
        assert caught.value.code == "SUMMARY_VERSION_CONFLICT"
        result = (await client.get(url)).json()
        assert result["status"] == "draft" and result["version"] == 2 and result["is_stale"]
        assert result["item_specifications"] == EDIT["item_specifications"]

    async def test_same_count_change_has_no_persisted_signal(self, api, initial, session_factory):
        client, url, case, *_ = api
        async with session_factory.begin() as session:
            message = await session.scalar(select(Message))
            message.content = "توضیحات قبلی را اصلاح می‌کنم."
            row = await session.get(Case, case.id)
            row.revision += 1
        # A general case revision cannot identify which public source was summarized.
        assert (await client.get(url)).json() == initial

    async def test_delayed_mark_cannot_target_replacement_with_same_version(
        self, api, initial, session_factory, monkeypatch
    ):
        client, url, case, *_ = api
        async with session_factory.begin() as session:
            session.add(public_message(case))
        mark_snapshot = repository.mark_stale
        replacement_id = uuid4()

        async def replace_before_write(session, snapshot):
            async with session_factory.begin() as writer:
                row = await writer.get(CaseSummary, snapshot.id)
                row.id = replacement_id
            return await mark_snapshot(session, snapshot)

        monkeypatch.setattr(repository, "mark_stale", replace_before_write)
        with pytest.raises(AppException) as caught:
            await mark(session_factory, case)
        assert caught.value.code == "SUMMARY_VERSION_CONFLICT"
        final = (await client.get(url)).json()
        assert final["id"] == str(replacement_id)
        assert final["version"] == initial["version"] and final["status"] == "draft"
