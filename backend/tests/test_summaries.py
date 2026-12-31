"""Isolated API tests with the real cookie dependencies and Phase A service."""

import asyncio
import json
from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.ai.exceptions import AIProviderError, AITimeoutError, ProviderFailure
from app.ai.mock_provider import SummaryMockProvider
from app.ai.tokens import conversation_tokens
from app.core.config import settings
from app.database.session import get_session
from app.main import create_app
from app.models import Case, CaseSummary, FoundItem, Message, User
from app.modules.auth.security import create_access_token

pytestmark = pytest.mark.asyncio
REPORT = "کیف مشکی با بند راه‌راه جا ماند."
CORRECTION = "رنگش را اشتباه گفتم، سرمه‌ای بود."


@pytest_asyncio.fixture
async def api(session_factory, accounts_and_trips, monkeypatch):
    monkeypatch.setenv("LLM_MODE", "mock")
    ids = accounts_and_trips
    agent_id = ids["agent_id"]
    async with session_factory.begin() as session:
        conn = await session.connection()
        for table in (Case, Message, CaseSummary, FoundItem):
            await conn.run_sync(table.__table__.create)
        case = Case(
            passenger_id=ids["passenger_a_id"],
            trip_id=ids["passenger_a_shared_trip_id"],
            assigned_agent_id=agent_id,
            status="in_progress",
            item_type="bag",
            description="description-secret",
        )
        other = Case(
            passenger_id=case.passenger_id,
            trip_id=case.trip_id,
            item_type="bag",
            description="other",
        )
        admin = User(role="admin", username="admin", password_hash="unused")
        second = User(role="agent", username="second", password_hash="unused")
        session.add_all([case, other, admin, second])
        await session.flush()
        session.add_all(
            [
                Message(
                    case_id=case.id, sender_id=case.passenger_id, role="passenger", content=REPORT
                ),
                Message(
                    case_id=other.id,
                    sender_id=case.passenger_id,
                    role="passenger",
                    content="other-secret",
                ),
                Message(
                    case_id=case.id,
                    role="agent",
                    sender_id=agent_id,
                    visibility="internal",
                    content="note-secret",
                ),
                Message(case_id=case.id, role="system", content="event-secret"),
                *(
                    Message(
                        case_id=case.id,
                        role="assistant",
                        stream_status=status,
                        content="partial-secret",
                    )
                    for status in ("streaming", "failed", "cancelled")
                ),
                FoundItem(
                    vehicle_id=accounts_and_trips["shared_vehicle_id"],
                    item_type="bag",
                    description="private",
                    location="private",
                    private_marker="driver-secret",
                    found_at=datetime.now(timezone.utc),
                ),
            ]
        )
    app = create_app()
    sessions = []

    async def override_session():
        async with session_factory() as session:
            sessions.append(session)
            yield session

    app.dependency_overrides[get_session] = override_session
    calls = []
    complete = SummaryMockProvider.complete

    async def record(self, messages):
        assert not sessions[-1].in_transaction()
        calls.append(messages)
        return await complete(self, messages)

    monkeypatch.setattr(SummaryMockProvider, "complete", record)
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
        headers={"Origin": "http://localhost:5173"},
    ) as client:
        login = await client.post(
            "/api/v1/auth/login", json={"username": "agent-a", "password": "agent-a-password"}
        )
        assert login.status_code == 200
        yield client, f"/api/v1/cases/{case.id}/summary", case, second.id, admin.id, calls


async def test_create_and_read_without_repeating_generation(api, session_factory):
    client, url, case, _, _, calls = api
    assert (await client.get(url)).json()["error"]["code"] == "SUMMARY_NOT_FOUND"
    async with session_factory.begin() as session:
        for i, (role, content) in enumerate(
            [("agent", "کدام وسیله؟"), ("assistant", "چه رنگی بود؟"), ("passenger", CORRECTION)], 1
        ):
            session.add(
                Message(
                    id=UUID(int=i),
                    case_id=case.id,
                    role=role,
                    content=content,
                    sender_id={"passenger": case.passenger_id, "agent": case.assigned_agent_id}.get(
                        role
                    ),
                    created_at=datetime(2030, 1, 1, tzinfo=timezone.utc),
                )
            )
    response = await client.post(url, json={})
    assert response.status_code == 201, response.text
    assert response.headers["Cache-Control"] == "no-store"
    data = response.json()
    assert set(data) == {
        "id",
        "case_id",
        "item_specifications",
        "missing_information",
        "suggested_question",
        "version",
        "status",
        "source_message_count",
        "is_stale",
        "created_at",
        "updated_at",
        "reviewed_at",
    }
    assert data["case_id"] == str(case.id)
    assert data["version"] == 1 and data["status"] == "draft"
    assert data["is_stale"] is False
    assert data["source_message_count"] == 4
    assert data["reviewed_at"] is None
    assert (await client.get(url)).json() == data
    duplicate = await client.post(url)
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "SUMMARY_ALREADY_EXISTS"
    (payload,) = calls
    assert conversation_tokens(payload) <= 180
    assert [(m.role, m.content) for m in payload[1:]] == [
        ("user", "[گزارش پیشین] " + REPORT),
        ("user", "[پشتیبان] کدام وسیله؟"),
        ("assistant", "چه رنگی بود؟"),
        ("user", "[اصلاح مسافر] " + CORRECTION),
    ]
    assert "secret" not in str([m.content for m in payload])
    async with session_factory() as session:
        row = (await session.scalars(select(CaseSummary))).one()
        assert row.id == UUID(data["id"]) and row.created_by_id == case.assigned_agent_id
        assert row.reviewed_by_id is None and row.reviewed_at is None
        assert "کیف" in row.content
        assert json.loads(row.content) == {
            key: data[key] for key in ("item_specifications", "missing_information")
        }
        assert row.suggested_question == data["suggested_question"]


async def test_count_precedes_truncation(api, session_factory):
    client, url, case, _, _, calls = api
    async with session_factory.begin() as session:
        for i in range(101):
            session.add(
                Message(
                    case_id=case.id,
                    role="passenger",
                    sender_id=case.passenger_id,
                    created_at=datetime(2030, 1, 1, 0, i // 60, i % 60, tzinfo=timezone.utc),
                    content="ممنون" if i < 100 else CORRECTION,
                )
            )
    result = await client.post(url)
    assert result.json()["source_message_count"] == 102
    (payload,) = calls
    assert len(payload) == 3 and conversation_tokens(payload) <= 180
    assert REPORT in payload[1].content and CORRECTION in payload[2].content


async def test_authentication_roles_origin_and_body(api):
    client, url, case, _, admin, calls = api
    for field in ("messages", "agent_id", "passenger_id", "system_prompt", "model", "provider"):
        assert (await client.post(url, json={field: "forged"})).status_code == 422
    origin = client.headers.pop("Origin")
    for headers in ({}, {"Origin": "https://untrusted.invalid"}):
        response = await client.post(url, headers=headers)
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "CSRF_VALIDATION_FAILED"
    client.headers["Origin"] = origin
    for token, status in [
        (None, 401),
        ("invalid", 401),
        (create_access_token(case.passenger_id), 403),
        (create_access_token(admin), 403),
    ]:
        client.cookies.clear()
        if token:
            client.cookies.set(settings.auth_cookie_name, token)
        for method in ("GET", "POST"):
            assert (await client.request(method, url)).status_code == status
    assert not calls


async def test_case_policy_is_shared(api, session_factory):
    client, url, case, second, _, calls = api
    for assignee, status, expected in [
        (None, "waiting_agent", 404),
        (second, "in_progress", 404),
        (case.assigned_agent_id, "closed", 409),
        (case.assigned_agent_id, "ai_handling", 409),
    ]:
        async with session_factory.begin() as session:
            row = await session.get(Case, case.id)
            row.assigned_agent_id = assignee
            row.status = status
        for method in ("GET", "POST"):
            result = await client.request(method, url)
            assert result.status_code == expected
            missing = await client.request(method, f"/api/v1/cases/{uuid4()}/summary")
            assert missing.status_code == 404
            if expected == 404:
                assert result.json() == missing.json()
    assert not calls


async def test_no_eligible_input(api, session_factory):
    client, url, case, _, _, calls = api
    async with session_factory.begin() as session:
        row = await session.scalar(
            select(Message).where(Message.case_id == case.id, Message.role == "passenger")
        )
        await session.delete(row)
    result = await client.post(url)
    assert (
        result.status_code == 409
        and result.json()["error"]["code"] == "SUMMARY_CONTEXT_UNAVAILABLE"
    )
    assert not calls


@pytest.mark.parametrize(
    "content",
    [
        "legacy-secret",
        "[]",
        '{"item_specifications":"secret"}',
        '{"item_specifications":"a","item_specifications":"b","missing_information":"secret"}',
    ],
)
async def test_incompatible_storage_is_not_rewritten(api, session_factory, content, caplog):
    client, url, case, _, _, calls = api
    async with session_factory.begin() as session:
        session.add(CaseSummary(case_id=case.id, content=content, suggested_question="question"))
    for response in (await client.get(url), await client.post(url)):
        assert response.status_code == 409
        assert "secret" not in response.text + caplog.text
    assert not calls
    async with session_factory() as session:
        assert await session.scalar(select(CaseSummary.content)) == content


@pytest.mark.parametrize(
    "failure,code",
    [
        (AITimeoutError(), "AI_TIMEOUT"),
        (AIProviderError(category=ProviderFailure.ACCESS), "AI_PROVIDER_ERROR"),
        ("invalid-secret", "AI_INVALID_RESPONSE"),
    ],
)
async def test_provider_failure_preserves_history(
    api, session_factory, monkeypatch, caplog, failure, code
):
    client, url, case, *_ = api

    async def fail(self, messages):
        if isinstance(failure, Exception):
            raise failure
        return failure

    monkeypatch.setattr(SummaryMockProvider, "complete", fail)
    result = await client.post(url)
    assert result.status_code == 503 and result.json()["error"]["code"] == code
    assert "secret" not in result.text + caplog.text
    assert (await client.get(url)).status_code == 404
    async with session_factory() as session:
        assert (
            await session.scalar(
                select(Message.content).where(
                    Message.case_id == case.id, Message.role == "passenger"
                )
            )
            == REPORT
        )


async def test_write_rollback_after_flush(api, session_factory, monkeypatch, caplog):
    client, url, *_ = api
    session_class = session_factory.class_
    flush = session_class.flush

    async def fail(self, *args, **kwargs):
        await flush(self, *args, **kwargs)
        raise SQLAlchemyError("private-secret")

    monkeypatch.setattr(session_class, "flush", fail)
    result = await client.post(url)
    assert result.status_code == 503 and "private-secret" not in result.text + caplog.text
    async with session_factory() as session:
        assert await session.scalar(select(CaseSummary.id)) is None


@pytest.mark.parametrize(
    "change", ["new", "edit", "assigned", "roundtrip", "closed", "manual", "cancel", "role"]
)
async def test_revalidate_after_generation(api, session_factory, monkeypatch, change):
    client, url, case, second, _, calls = api
    started = asyncio.Event()
    release = asyncio.Event()
    complete = SummaryMockProvider.complete

    async def blocked(self, messages):
        started.set()
        await release.wait()
        return await complete(self, messages)

    monkeypatch.setattr(SummaryMockProvider, "complete", blocked)
    task = asyncio.create_task(client.post(url))
    try:
        await asyncio.wait_for(started.wait(), 3)
        async with session_factory.begin() as session:
            row = await session.get(Case, case.id)
            if change == "new":
                session.add(
                    Message(
                        case_id=row.id,
                        role="passenger",
                        sender_id=row.passenger_id,
                        content=CORRECTION,
                    )
                )
            elif change == "edit":
                message = await session.scalar(
                    select(Message).where(Message.case_id == row.id, Message.role == "passenger")
                )
                message.content = CORRECTION
            elif change == "assigned":
                row.assigned_agent_id = second
            elif change == "roundtrip":
                row.assignment_version += 2
            elif change == "closed":
                row.status = "closed"
            elif change == "role":
                agent = await session.get(User, row.assigned_agent_id)
                agent.role = "passenger"
            elif change == "manual":
                summary = CaseSummary(case_id=row.id, content="initial", version=1)
                session.add(summary)
                await session.flush()
                summary.content = "manual edit"
                summary.version = 2
                summary.status = "approved"
    finally:
        if change == "cancel":
            task.cancel()
        release.set()
    if change == "cancel":
        with pytest.raises(asyncio.CancelledError):
            await task
    else:
        response = await task
        assert response.status_code == (403 if change == "role" else 409)
        if change in ("new", "edit"):
            assert response.json()["error"]["code"] == "SUMMARY_SOURCE_CHANGED"
    async with session_factory() as session:
        rows = (await session.scalars(select(CaseSummary))).all()
        if change == "manual":
            assert [(r.content, r.status, r.version) for r in rows] == [
                ("manual edit", "approved", 2)
            ]
        else:
            assert not rows


async def test_overlapping_posts_recheck_winner_before_insert(api, monkeypatch):
    """Control completion order explicitly. PostgreSQL tests cover simultaneous inserts."""
    client, url, *_ = api
    first_started = asyncio.Event()
    release = asyncio.Event()
    complete = SummaryMockProvider.complete

    async def delayed(self, messages):
        if not first_started.is_set():
            first_started.set()
            await release.wait()
        return await complete(self, messages)

    monkeypatch.setattr(SummaryMockProvider, "complete", delayed)
    first = asyncio.create_task(client.post(url))
    try:
        await asyncio.wait_for(first_started.wait(), 3)
        second = await client.post(url)
        assert second.status_code == 201
    finally:
        release.set()
    late = await first
    assert late.status_code == 409 and late.json()["error"]["code"] == "SUMMARY_ALREADY_EXISTS"
    assert (await client.get(url)).json() == second.json()


async def test_production_summary_routes(client):
    response = await client.get("/openapi.json")
    assert response.status_code == 200
    paths = response.json()["paths"]
    root = "/api/v1/cases/{case_id}/summary"
    assert {path for path in paths if "/summary" in path} == {root, root + "/review"}
    assert set(paths[root]) == {"post", "get", "patch"}
    assert set(paths[root + "/review"]) == {"post"}
    for path in (root, root + "/review"):
        for method, operation in paths[path].items():
            code = "201" if method == "post" and path == root else "200"
            schema = operation["responses"][code]["content"]["application/json"]["schema"]
            assert schema["$ref"].endswith("/SummaryResponse")
            denied = await client.request(method, path.replace("{case_id}", str(uuid4())))
            assert denied.status_code == 401


@pytest.mark.parametrize("decision", ["approved", "rejected", None])
async def test_regeneration_preserves_prior_work(api, session_factory, decision):
    client, url, case, *_, calls = api
    assert (await client.post(url)).status_code == 201
    edit = {"expected_version": 1, "item_specifications": "کیف با سگک شکسته"}
    previous = (await client.patch(url, json=edit)).json()
    assert previous["version"] == 2
    if decision:
        review = {"expected_version": 2, "decision": decision}
        previous = (await client.post(url + "/review", json=review)).json()
    intent = {"regenerate": True, "expected_version": previous["version"]}
    if decision != "rejected":
        assert (await client.post(url, json=intent)).status_code == 409
        async with session_factory.begin() as session:
            session.add(
                Message(
                    case_id=case.id,
                    sender_id=case.passenger_id,
                    role="passenger",
                    content=CORRECTION,
                )
            )
        assert (await client.get(url)).json()["is_stale"]
    assert (await client.post(url, json={"regenerate": True})).status_code == 422
    assert (await client.post(url, json={"expected_version": 1})).status_code == 422
    assert len(calls) == 1
    response = await client.post(url, json=intent)
    assert response.status_code == 201
    fresh = response.json()
    assert fresh["id"] != previous["id"] and fresh["version"] == previous["version"] + 1
    assert fresh["status"] == "draft" and not fresh["is_stale"] and not fresh["reviewed_at"]
    assert (await client.get(url)).json() == fresh
    assert (await client.post(url, json=intent)).status_code == 409
    assert len(calls) == 2
    assert (
        await client.patch(url, json={**edit, "expected_version": previous["version"]})
    ).status_code == 409
    async with session_factory() as session:
        old = await session.get(CaseSummary, UUID(previous["id"]))
        assert json.loads(old.content)["item_specifications"] == edit["item_specifications"]
        assert old.status == previous["status"] and old.version == previous["version"]
        if decision:
            assert old.reviewed_at and old.reviewed_by_id == case.assigned_agent_id


async def test_ambiguous_latest_version_is_read_only(api, session_factory):
    client, url, case, *_, calls = api
    assert (await client.post(url)).status_code == 201
    async with session_factory.begin() as session:
        session.add(CaseSummary(case_id=case.id, version=1, content="ambiguous"))
    for response in (
        await client.get(url),
        await client.post(url, json={"regenerate": True, "expected_version": 1}),
        await client.patch(url, json={"expected_version": 1, "suggested_question": "کجا بود؟"}),
    ):
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "SUMMARY_INCOMPATIBLE"
    assert len(calls) == 1
