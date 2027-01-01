"""Use a private PostgreSQL schema. No model key or network provider required."""

import asyncio
import json
import os
from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateSchema, DropSchema

from app.database.base import Base
from app.models import Case, ChatAttempt, Message
from app.modules.chat import attempts, provider


@pytest_asyncio.fixture
async def session_factory(monkeypatch):
    # Also used by the shared client and accounts_and_trips fixtures.
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to an isolated postgresql+asyncpg test database")
    schema = "chat_test_" + uuid4().hex
    engine = create_async_engine(url, execution_options={"schema_translate_map": {None: schema}})
    try:
        async with engine.begin() as conn:
            await conn.execute(CreateSchema(schema))
            await conn.run_sync(Base.metadata.create_all)
        factory = async_sessionmaker(engine, expire_on_commit=False)
        monkeypatch.setattr(attempts, "SessionLocal", factory)
        try:
            yield factory
        finally:
            async with engine.begin() as conn:
                await conn.execute(DropSchema(schema, cascade=True))
    finally:
        await engine.dispose()


@pytest.mark.asyncio
async def test_stream_and_retry(client, accounts_and_trips, session_factory, monkeypatch):
    owner = accounts_and_trips["passenger_a_id"]
    async with session_factory.begin() as session:
        case = Case(
            passenger_id=owner,
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Lost bag",
        )
        session.add(case)
        await session.flush()
        session.add(
            Message(
                case_id=case.id,
                sender_id=accounts_and_trips["agent_id"],
                role="agent",
                visibility="internal",
                content="private",
            )
        )

    login = await client.post(
        "/api/v1/auth/login", json={"username": "passenger-a", "password": "passenger-a-password"}
    )
    assert login.status_code == 200
    root = f"/api/v1/cases/{case.id}"
    calls = []

    async def offline(case_id, history, *, on_attempt):
        on_attempt(1)
        calls.append((case_id, history))
        await asyncio.sleep(0.05)
        yield "first "
        if len(calls) == 1:
            raise RuntimeError("Simulated interruption")
        yield "second"

    monkeypatch.setattr(provider, "generate", offline)
    body = {"content": "lost bag", "client_message_id": str(uuid4())}
    failed = await client.post(root + "/chat/stream", json=body)
    assert failed.status_code == 200
    assert failed.headers["content-type"].startswith("text/event-stream")
    assert "event: text_delta" in failed.text and "AI_PROVIDER_ERROR" in failed.text
    assert "event: message_end" not in failed.text
    replay = await client.post(root + "/chat/stream", json=body)
    assert "STREAM_FAILED" in replay.text
    assert calls == [(case.id, [("passenger", "lost bag")])]
    history = (await client.get(root + "/messages")).json()
    assert history["total"] == 2
    reply, question = history["items"]
    assert reply["can_retry"] and reply["stream_status"] == "failed" and reply["content"] == ""
    assert question["content"] == "lost bag"
    retry = {"message_id": reply["id"]}
    results = await asyncio.gather(
        *(client.post(root + "/chat/retry", json=retry) for _ in range(2))
    )
    assert all(r.status_code == 200 for r in results)
    assert any("event: message_end" in r.text for r in results)
    assert calls == [(case.id, [("passenger", "lost bag")])] * 2
    async with session_factory() as session:
        messages = list(
            await session.scalars(
                select(Message).where(Message.visibility == "public").order_by(Message.created_at)
            )
        )
        assert [m.stream_status for m in messages] == ["completed", "failed", "completed"]
        assert messages[0].sender_id == owner
        assert messages[2].content == "first second"
        assert len(list(await session.scalars(select(ChatAttempt)))) == 2

    conflict = await client.post(root + "/chat/stream", json={**body, "content": "different"})
    assert conflict.status_code == 409
    new = await client.post(root + "/chat/stream", json={**body, "client_message_id": str(uuid4())})
    assert "event: message_end" in new.text
    assert len(calls) == 3


@pytest.mark.asyncio
@pytest.mark.parametrize("scenario", ["before_first", "waiting", "after_first", "empty"])
async def test_assignment_during_stream(
    client, accounts_and_trips, session_factory, monkeypatch, scenario
):
    async with session_factory.begin() as session:
        case = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Lost bag",
        )
        session.add(case)

    login = await client.post(
        "/api/v1/auth/login", json={"username": "passenger-a", "password": "passenger-a-password"}
    )
    assert login.status_code == 200

    async def offline(case_id, history, *, on_attempt):
        on_attempt(1)
        if scenario == "empty":
            return
        if scenario == "after_first":
            yield "first"
        # Commit the claim independently, before the next provider result.
        async with session_factory.begin() as session:
            assigned = await session.get(Case, case_id, with_for_update=True)
            assigned.assigned_agent_id = accounts_and_trips["agent_id"]
            assigned.assignment_version += 1
            assigned.status = "in_progress"
        if scenario == "waiting":
            await asyncio.Event().wait()  # The assignment monitor must cancel this read.
        yield "late"

    monkeypatch.setattr(provider, "generate", offline)
    root = f"/api/v1/cases/{case.id}"
    response = await asyncio.wait_for(
        client.post(
            root + "/chat/stream", json={"content": "lost bag", "client_message_id": str(uuid4())}
        ),
        timeout=5,
    )
    assert response.status_code == 200
    assert "event: message_start" in response.text
    assert response.text.count("event: text_delta") == int(scenario == "after_first")
    assert "late" not in response.text and "event: message_end" not in response.text
    assert response.text.count("event: error") == 1
    reply, question = (await client.get(root + "/messages")).json()["items"]
    assert question["content"] == "lost bag" and question["stream_status"] == "completed"
    assert reply["content"] == ""
    if scenario == "empty":
        assert reply["stream_status"] == "failed"
        assert "AI_PROVIDER_ERROR" in response.text
    else:
        assert reply["stream_status"] == "cancelled" and not reply["can_retry"]
        assert "STREAM_CANCELLED" in response.text
        assert "AI_PROVIDER_ERROR" not in response.text


@pytest.mark.asyncio
async def test_claim_while_provider_waits_for_first_chunk(
    client, accounts_and_trips, session_factory, monkeypatch
):
    owner = accounts_and_trips["passenger_a_id"]
    async with session_factory.begin() as session:
        case = Case(
            passenger_id=owner,
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Lost bag",
        )
        session.add(case)

    login = await client.post(
        "/api/v1/auth/login", json={"username": "passenger-a", "password": "passenger-a-password"}
    )
    assert login.status_code == 200
    started = asyncio.Event()
    stopped = asyncio.Event()

    async def blocked_provider(case_id, history, *, on_attempt):
        on_attempt(1)
        started.set()
        try:
            await asyncio.Event().wait()  # Only cancellation can unblock the first read.
            yield "unexpected text"
        finally:
            stopped.set()

    async def claim():
        await started.wait()
        async with session_factory.begin() as session:
            assigned = await session.get(Case, case.id, with_for_update=True)
            assert assigned.assignment_version == case.assignment_version
            assert not stopped.is_set()
            assigned.assigned_agent_id = accounts_and_trips["agent_id"]
            assigned.assignment_version += 1
            assigned.status = "in_progress"

    monkeypatch.setattr(provider, "generate", blocked_provider)
    body = {"content": "lost bag", "client_message_id": str(uuid4())}
    request = asyncio.create_task(client.post(f"/api/v1/cases/{case.id}/chat/stream", json=body))
    try:
        await asyncio.wait_for(claim(), timeout=5)
        response = await asyncio.wait_for(request, timeout=5)
    finally:
        if not request.done():
            request.cancel()
            await asyncio.gather(request, return_exceptions=True)

    assert stopped.is_set()
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "AI_PROVIDER_ERROR" not in response.text
    events = [line for line in response.text.splitlines() if line.startswith("event:")]
    assert events == ["event: message_start", "event: error"]
    start, error = [
        json.loads(line[5:]) for line in response.text.splitlines() if line.startswith("data:")
    ]
    assert error["code"] == "STREAM_CANCELLED"

    async with session_factory() as session:
        rows = (await session.scalars(select(Message).where(Message.case_id == case.id))).all()
        assert len(rows) == 2
        (question,) = [row for row in rows if row.role == "passenger"]
        (reply,) = [row for row in rows if row.role == "assistant"]
        assert question.sender_id == owner and question.stream_status == "completed"
        assert question.client_message_id == body["client_message_id"]
        assert question.content == body["content"]
        assert str(reply.id) == start["message_id"]
        assert reply.stream_status == "cancelled" and reply.content == ""


@pytest.mark.asyncio
async def test_initial_stream_uses_saved_question_once(client, accounts_and_trips, monkeypatch):
    from app.ai.mock_provider import MockProvider

    monkeypatch.setenv("LLM_MODE", "mock")
    calls = []

    async def stream(self, messages):
        calls.append([(m.role, m.content) for m in messages[1:]])
        await asyncio.sleep(0.05)
        yield "چه "
        yield "رنگی؟"

    monkeypatch.setattr(MockProvider, "stream", stream)

    async def login(name):
        response = await client.post(
            "/api/v1/auth/login", json={"username": name, "password": name + "-password"}
        )
        assert response.status_code == 200

    await login("passenger-a")
    body = {
        "trip_id": str(accounts_and_trips["passenger_a_shared_trip_id"]),
        "item_type": "bag",
        "description": "کیف چرمی",
        "client_message_id": str(uuid4()),
    }
    created = await client.post("/api/v1/cases", json=body)
    assert created.status_code == 201
    root = "/api/v1/cases/" + created.json()["id"]
    question, = (await client.get(root + "/messages")).json()["items"]
    assert question["client_message_id"] == body["client_message_id"]
    initial = {"initial_message_id": question["id"]}
    url = root + "/chat/stream"
    await login("passenger-b")
    assert (await client.post(url, json=initial)).status_code == 404
    assert (await client.get(root + "/messages")).status_code == 404
    await login("passenger-a")
    pair = await asyncio.gather(*(client.post(url, json=initial) for _ in range(2)))
    assert any("event: message_end" in r.text for r in pair)
    replay = await client.post(url, json=initial)
    assert "چه رنگی؟" in replay.text and "event: message_end" in replay.text
    assert calls == [[("user", "کیف چرمی")]]
    again = {"client_message_id": str(uuid4()), "content": body["description"]}
    for _ in range(2):
        assert "event: message_end" in (await client.post(url, json=again)).text
    assert len(calls) == 2
    assert calls[1] == [("user", "کیف چرمی"), ("assistant", "چه رنگی؟"), ("user", "کیف چرمی")]
    assert (await client.get(root + "/messages")).json()["total"] == 4


@pytest.mark.asyncio
async def test_four_chats_while_agent_saves_note(client, accounts_and_trips, monkeypatch, caplog):
    """Page 9: observe actual SSE frames before HTTPX buffers the response."""
    import logging
    from time import monotonic

    from httpx import ASGITransport, AsyncClient

    from app.main import app
    from app.modules.chat.response import logger

    monkeypatch.setenv("LLM_MODE", "mock")
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    caplog.set_level(logging.INFO, logger=logger.name)
    ready = asyncio.Event()
    first = set()

    async def observe(scope, receive, send):
        async def forward(event):
            if b"event: text_delta" in event.get("body", b""):
                first.add(scope["path"])
                if len(first) == 4:
                    ready.set()
            await send(event)

        await app(scope, receive, forward)

    async def login(http, name):
        result = await http.post(
            "/api/v1/auth/login", json={"username": name, "password": name + "-password"}
        )
        assert result.status_code == 200

    await login(client, "agent-a")
    async with AsyncClient(
        transport=ASGITransport(app=observe),
        base_url="http://test",
        headers={"Origin": "http://localhost:5173"},
    ) as passenger:
        await login(passenger, "passenger-a")
        cases = []
        for index in range(5):
            report = f"کیف چرمی {index}"
            created = await passenger.post("/api/v1/cases", json={
                "trip_id": str(accounts_and_trips["passenger_a_shared_trip_id"]),
                "item_type": "bag",
                "description": report,
                "client_message_id": str(uuid4()),
            })
            assert created.status_code == 201
            root = "/api/v1/cases/" + created.json()["id"]
            (question,) = (await passenger.get(root + "/messages")).json()["items"]
            cases.append((root, question["id"], report))

        support, _, _ = cases.pop()
        assert (await passenger.post(support + "/escalate", json={})).status_code == 200
        assert (await client.post(support + "/claim", json={})).status_code == 200
        start = monotonic()
        async with asyncio.TaskGroup() as group:
            jobs = [
                group.create_task(passenger.post(
                    root + "/chat/stream", json={"initial_message_id": message_id}
                ))
                for root, message_id, _ in cases
            ]
            await asyncio.wait_for(ready.wait(), 6)
            assert (await client.get(support + "/messages")).status_code == 200
            notes = support + "/internal-notes"
            saved = await client.post(
                notes, json={"content": "private note", "client_message_id": str(uuid4())}
            )
            assert saved.status_code == 201
            assert (await client.get(notes)).json()["total"] == 1
            assert not any(job.done() for job in jobs)
            logger.info("support_note_ms=%d", round((monotonic() - start) * 1000))

        logs = {}
        for record in caplog.records:
            if record.name == logger.name and record.getMessage().startswith("chat="):
                fields = dict(pair.split("=", 1) for pair in record.getMessage().split())
                logs[fields["chat"]] = fields
        assert len(logs) == 4
        for job, (root, _, report) in zip(jobs, cases):
            frames = job.result().text
            assert frames.count("event: text_delta") == 4 and "event: message_end" in frames
            reply, question = (await passenger.get(root + "/messages")).json()["items"]
            assert question["content"] == report
            assert reply["stream_status"] == "completed"
            entry = logs[reply["id"]]
            assert entry["requests"] == "1"
            assert 900 <= int(entry["first_delta_ms"]) < 3000
            assert 3900 <= int(entry["duration_ms"]) < 7000
