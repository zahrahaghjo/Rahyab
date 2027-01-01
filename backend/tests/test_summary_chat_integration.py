"""Real FastAPI, cookie auth, Chat and AI against an isolated SQLite session."""

from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.ai.mock_provider import MockProvider
from app.ai.prompts import FOLLOW_UP_SYSTEM_PROMPT
from app.models import Case, CaseSummary, ChatAttempt, Message, RealtimeEvent
from app.modules.chat import attempts


@pytest.mark.asyncio
@pytest.mark.parametrize("initial_only", [False, True])
async def test_passenger_stream_retry_and_assigned_summary(
    initial_only, client, session_factory, accounts_and_trips, monkeypatch
):
    monkeypatch.setenv("LLM_MODE", "mock")
    monkeypatch.setattr(attempts, "SessionLocal", session_factory)
    async with session_factory.begin() as session:
        conn = await session.connection()
        for model in (Case, Message, ChatAttempt, CaseSummary, RealtimeEvent):
            await conn.run_sync(model.__table__.create)
        # Chat uses PostgreSQL's wall clock for ordering inserts.
        raw = await conn.get_raw_connection()
        await raw.driver_connection.create_function(
            "clock_timestamp", 0, lambda: datetime.now(timezone.utc).isoformat(" ")
        )

    calls = []
    original = MockProvider.stream

    def stream(self, messages):
        calls.append(messages)
        return original(
            MockProvider(chunk_delay=0, fail_after_two=not initial_only and len(calls) == 1),
            messages,
        )

    monkeypatch.setattr(MockProvider, "stream", stream)

    async def login(name):
        response = await client.post(
            "/api/v1/auth/login", json={"username": name, "password": name + "-password"}
        )
        assert response.status_code == 200

    await login("passenger-a")
    report = "یه کیف مشکی روی صندلی عقب جا گذاشتم."
    correction = "اشتباه گفتم، رنگش سرمه‌ای بود."
    payload = {
        "trip_id": str(accounts_and_trips["passenger_a_shared_trip_id"]),
        "item_type": "bag",
        "description": report,
        "client_message_id": str(uuid4()),
    }
    created = await client.post("/api/v1/cases", json=payload)
    assert created.status_code == 201
    case_id = UUID(created.json()["id"])
    root = f"/api/v1/cases/{case_id}"
    if initial_only:
        history = (await client.get(root + "/messages")).json()["items"]
        initial_message_id = next(message["id"] for message in history if message["content"] == report)
        body = {"initial_message_id": initial_message_id}
        for _ in range(2):
            response = await client.post(root + "/chat/stream", json=body)
            assert response.status_code == 200
            assert "message_end" in response.text
        assert len(calls) == 1
        history = (await client.get(root + "/messages")).json()
        assert history["total"] == 2
        assert sum(m["content"] == report for m in history["items"]) == 1
        return
    url = root + "/summary"
    agent = accounts_and_trips["agent_id"]
    async with session_factory.begin() as session:
        other = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=UUID(payload["trip_id"]),
            item_type="bag",
            description="other",
        )
        session.add(other)
        await session.flush()
        session.add_all(
            [
                Message(
                    case_id=other.id,
                    role="passenger",
                    sender_id=other.passenger_id,
                    content="other",
                ),
                Message(
                    case_id=case_id,
                    role="agent",
                    sender_id=agent,
                    visibility="internal",
                    content="private",
                ),
                Message(
                    case_id=case_id, role="assistant", stream_status="cancelled", content="partial"
                ),
            ]
        )
    body = {"content": correction, "client_message_id": str(uuid4())}
    failed = await client.post(root + "/chat/stream", json=body)
    assert failed.text.count("event: text_delta") == 2 and "AI_PROVIDER_ERROR" in failed.text
    assert "message_end" not in failed.text
    history = (await client.get(root + "/messages")).json()["items"]
    failed_id = next(m["id"] for m in history if m["stream_status"] == "failed")
    assert [m["content"] for m in history if m["role"] == "passenger"] == [correction, report]
    for _ in range(2):
        result = await client.post(root + "/chat/retry", json={"message_id": failed_id})
        assert "event: message_end" in result.text
    assert len(calls) == 2 and calls[0] == calls[1]
    assert [m.content for m in calls[0]] == [FOLLOW_UP_SYSTEM_PROMPT, report, correction]
    assert (await client.get(url)).status_code == 403
    await login("agent-a")
    assert (await client.post(url)).status_code == 404

    # Simulate the missing claim operation after two provider deltas.
    async def takeover(self, messages):
        count = 0
        async for part in original(MockProvider(chunk_delay=0), messages):
            yield part
            count += 1
            if count == 2:
                async with session_factory.begin() as writer:
                    case = await writer.get(Case, case_id)
                    case.assigned_agent_id = agent
                    case.status = "in_progress"
                    case.assignment_version += 1

    monkeypatch.setattr(MockProvider, "stream", takeover)
    await login("passenger-a")
    cancelled = await client.post(
        root + "/chat/stream",
        json={"content": "هنوز خبری نشده؟", "client_message_id": str(uuid4())},
    )
    assert cancelled.text.count("event: text_delta") == 2
    assert "STREAM_CANCELLED" in cancelled.text and "message_end" not in cancelled.text
    await login("agent-a")
    async with session_factory() as session:
        rows = (await session.scalars(select(Message).where(Message.case_id == case_id))).all()
        assert sum(row.content == correction for row in rows) == 1
        assert (
            sum(row.role == "assistant" and row.stream_status == "completed" for row in rows) == 1
        )
    draft = await client.post(url)
    assert draft.status_code == 201
    assert draft.json()["source_message_count"] == 4
    facts = draft.json()["item_specifications"]
    assert "سرمه‌ای" in facts and "مشکی" not in facts
    assert "کیف" in facts and "صندلی عقب" in facts
    assert "private" not in draft.text and "other" not in draft.text
    assert (await client.get(url)).json() == draft.json()
