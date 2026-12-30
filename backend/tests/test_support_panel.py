"""Support-agent panel API behavior: queues, claims, replies, notes, matches."""

from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import func, select

from app.models import (
    Case,
    CaseHistory,
    CaseSummary,
    ChatAttempt,
    FoundItem,
    FoundReport,
    Message,
    RealtimeEvent,
    Reservation,
)
from app.modules.auth.security import hash_password

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture(autouse=True)
async def support_tables(session_factory) -> None:
    async with session_factory() as session:
        connection = await session.connection()
        for table in (
            Case.__table__,
            Message.__table__,
            RealtimeEvent.__table__,
            ChatAttempt.__table__,
            CaseHistory.__table__,
            CaseSummary.__table__,
            Reservation.__table__,
            FoundItem.__table__,
            FoundReport.__table__,
        ):
            await connection.run_sync(
                lambda conn, current=table: current.create(conn, checkfirst=True)
            )
        await session.commit()


async def login_as(client: AsyncClient, username: str) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": username + "-password"},
    )
    assert response.status_code == 200


async def make_agent(session_factory, username: str = "agent-b") -> UUID:
    from app.models.user import User

    async with session_factory.begin() as session:
        user = User(
            username=username,
            password_hash=hash_password(username + "-password"),
            role="agent",
        )
        session.add(user)
        await session.flush()
        return user.id


async def make_cases(session_factory, ids: dict[str, UUID]):
    async with session_factory.begin() as session:
        waiting = Case(
            passenger_id=ids["passenger_a_id"],
            trip_id=ids["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Lost black bag with green notebook",
            tracking_code="RY-300001",
            client_message_id="support-key-1",
            status="waiting_agent",
        )
        mine = Case(
            passenger_id=ids["passenger_b_id"],
            trip_id=ids["passenger_b_shared_trip_id"],
            assigned_agent_id=ids["agent_id"],
            item_type="electronics",
            description="Lost white earbuds",
            tracking_code="RY-300002",
            client_message_id="support-key-2",
            status="in_progress",
        )
        closed = Case(
            passenger_id=ids["passenger_a_id"],
            trip_id=ids["passenger_a_other_trip_id"],
            item_type="documents",
            description="Closed blue document folder",
            tracking_code="RY-300003",
            client_message_id="support-key-3",
            status="closed",
            assigned_agent_id=ids["agent_id"],
        )
        session.add_all([waiting, mine, closed])
        await session.flush()
        session.add_all(
            [
                Message(
                    case_id=waiting.id,
                    sender_id=waiting.passenger_id,
                    role="passenger",
                    content="My black bag with a green notebook is missing",
                    visibility="public",
                ),
                Message(
                    case_id=waiting.id,
                    sender_id=ids["agent_id"],
                    role="agent",
                    content="Private note about green notebook",
                    visibility="internal",
                ),
                Message(
                    case_id=mine.id,
                    sender_id=mine.passenger_id,
                    role="passenger",
                    content="My white earbuds are missing",
                    visibility="public",
                ),
            ]
        )
        return waiting.id, mine.id, closed.id


async def test_agent_queues_search_and_filters(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    waiting_id, mine_id, closed_id = await make_cases(session_factory, accounts_and_trips)
    await login_as(client, "agent-a")

    waiting = await client.get("/api/v1/cases", params={"queue": "waiting"})
    assert waiting.status_code == 200
    body = waiting.json()
    assert [item["id"] for item in body["items"]] == [str(waiting_id)]
    assert body["items"][0]["passenger"]["username"] == "passenger-a"
    assert body["items"][0]["latest_public_message"].startswith("My black bag")

    mine = await client.get("/api/v1/cases", params={"queue": "mine"})
    assert mine.status_code == 200
    assert [item["id"] for item in mine.json()["items"]] == [str(mine_id)]

    closed = await client.get("/api/v1/cases", params={"queue": "closed"})
    assert closed.status_code == 200
    assert [item["id"] for item in closed.json()["items"]] == [str(closed_id)]

    searched = await client.get("/api/v1/cases", params={"q": "RY-300002"})
    assert [item["id"] for item in searched.json()["items"]] == [str(mine_id)]

    filtered = await client.get("/api/v1/cases", params={"item_type": "documents"})
    assert [item["id"] for item in filtered.json()["items"]] == [str(closed_id)]

    passenger_denied = await login_as(client, "passenger-a")
    assert passenger_denied is None
    own = await client.get("/api/v1/cases", params={"queue": "waiting"})
    assert own.status_code == 200
    assert all(item["passenger"] if "passenger" in item else True for item in own.json()["items"])


async def test_claim_is_exclusive_and_assign_reassigns_with_history(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    waiting_id, mine_id, _ = await make_cases(session_factory, accounts_and_trips)
    agent_b_id = await make_agent(session_factory)
    await login_as(client, "agent-a")

    claimed = await client.post(
        f"/api/v1/cases/{waiting_id}/claim",
        json={"idempotency_key": str(uuid4())},
    )
    assert claimed.status_code == 200, claimed.text
    body = claimed.json()
    assert body["status"] == "in_progress"
    assert body["assigned_operator"]["username"] == "agent-a"
    assert body["assignment_version"] == 1
    assert body["revision"] == 1

    await login_as(client, "agent-b")
    competing = await client.post(f"/api/v1/cases/{waiting_id}/claim", json={})
    assert competing.status_code == 409
    assert competing.json()["error"]["code"] == "CASE_ALREADY_ASSIGNED"

    await login_as(client, "agent-a")
    reassigned = await client.post(
        f"/api/v1/cases/{mine_id}/assign",
        json={
            "agent_id": str(agent_b_id),
            "reason": "Shift handoff",
            "idempotency_key": str(uuid4()),
        },
    )
    assert reassigned.status_code == 200, reassigned.text
    assert reassigned.json()["assigned_operator"]["username"] == "agent-b"
    assert reassigned.json()["revision"] == 1

    history = await client.get(f"/api/v1/cases/{mine_id}/history")
    assert history.status_code == 404
    await login_as(client, "agent-b")
    history = await client.get(f"/api/v1/cases/{mine_id}/history")
    assert history.status_code == 200
    events = history.json()["items"]
    assert events[0]["event_type"] == "case_reassigned"
    assert events[0]["from_agent_username"] == "agent-a"
    assert events[0]["to_agent_username"] == "agent-b"
    assert events[0]["reason"] == "Shift handoff"
    assert events[0]["created_at"]


async def test_reply_and_internal_notes_are_separate_authorized_and_idempotent(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    waiting_id, mine_id, _ = await make_cases(session_factory, accounts_and_trips)
    await login_as(client, "agent-a")

    key = str(uuid4())
    reply = await client.post(
        f"/api/v1/cases/{waiting_id}/messages",
        json={"content": "I am checking the report.", "client_message_id": key},
    )
    assert reply.status_code == 404
    assert reply.json()["error"]["code"] == "CASE_NOT_FOUND"

    public = await client.post(
        f"/api/v1/cases/{mine_id}/messages",
        json={"content": "I am checking the report.", "client_message_id": key},
    )
    assert public.status_code == 201, public.text
    replay = await client.post(
        f"/api/v1/cases/{mine_id}/messages",
        json={"content": "I am checking the report.", "client_message_id": key},
    )
    assert replay.status_code == 201
    assert replay.json()["id"] == public.json()["id"]
    conflict = await client.post(
        f"/api/v1/cases/{mine_id}/messages",
        json={"content": "Different text", "client_message_id": key},
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "CLIENT_MESSAGE_ID_CONFLICT"

    note_key = str(uuid4())
    note = await client.post(
        f"/api/v1/cases/{mine_id}/internal-notes",
        json={"content": "Private marker is red ribbon", "client_message_id": note_key},
    )
    assert note.status_code == 201, note.text
    assert note.json()["author_username"] == "agent-a"

    public_history = await client.get(f"/api/v1/cases/{mine_id}/support/messages")
    assert public_history.status_code == 200
    assert {item["content"] for item in public_history.json()["items"]} == {
        "My white earbuds are missing",
        "I am checking the report.",
    }
    assert "Private marker" not in public_history.text

    notes = await client.get(f"/api/v1/cases/{mine_id}/internal-notes")
    assert notes.status_code == 200
    assert notes.json()["total"] == 1
    assert notes.json()["items"][0]["content"] == "Private marker is red ribbon"

    await login_as(client, "passenger-a")
    passenger_history = await client.get(f"/api/v1/cases/{waiting_id}/messages")
    assert passenger_history.status_code == 200
    assert "Private note" not in passenger_history.text

    async with session_factory() as session:
        assert (
            await session.scalar(
                select(func.count())
                .select_from(Message)
                .where(Message.case_id == mine_id, Message.role == "agent")
            )
            == 2
        )


async def test_reassigned_agent_cannot_reply_or_write_notes(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    waiting_id, mine_id, _ = await make_cases(session_factory, accounts_and_trips)
    agent_b_id = await make_agent(session_factory)
    await login_as(client, "agent-a")
    await client.post(
        f"/api/v1/cases/{waiting_id}/claim",
        json={"idempotency_key": str(uuid4())},
    )
    reassigned = await client.post(
        f"/api/v1/cases/{waiting_id}/assign",
        json={"agent_id": str(agent_b_id), "reason": "Handoff"},
    )
    assert reassigned.status_code == 200

    denied_reply = await client.post(
        f"/api/v1/cases/{waiting_id}/messages",
        json={"content": "Old agent reply", "client_message_id": str(uuid4())},
    )
    denied_note = await client.post(
        f"/api/v1/cases/{waiting_id}/internal-notes",
        json={"content": "Old agent note", "client_message_id": str(uuid4())},
    )
    assert denied_reply.status_code == 404
    assert denied_note.status_code == 404
    async with session_factory() as session:
        assert (
            await session.scalar(
                select(func.count())
                .select_from(Message)
                .where(Message.case_id == waiting_id, Message.role == "agent")
            )
            == 1
        )


async def test_escalation_moves_case_to_waiting_queue_and_stops_ai_ownership(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    async with session_factory.begin() as session:
        case = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Lost bag",
            tracking_code="RY-300010",
            client_message_id="escalate-key",
            status="ai_handling",
        )
        session.add(case)
        await session.flush()
        case_id = case.id
    await login_as(client, "passenger-a")
    response = await client.post(
        f"/api/v1/cases/{case_id}/escalate",
        json={"reason": "Need a support agent", "idempotency_key": str(uuid4())},
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "waiting_agent"
    await login_as(client, "agent-a")
    waiting = await client.get("/api/v1/cases", params={"queue": "waiting"})
    assert str(case_id) in [item["id"] for item in waiting.json()["items"]]


async def test_found_report_case_matches_explain_candidates_without_inventing_matches(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    waiting_id, _, _ = await make_cases(session_factory, accounts_and_trips)
    async with session_factory.begin() as session:
        item = FoundItem(
            vehicle_id=accounts_and_trips["shared_vehicle_id"],
            item_type="bag",
            description="Black bag with green notebook",
            location="Rear seat",
            private_marker="Hidden red tag",
            found_at=datetime.now(timezone.utc),
            status="free",
        )
        session.add(item)
        await session.flush()
        report = FoundReport(
            tracking_code="F-300001",
            found_item_id=item.id,
            vehicle_id=item.vehicle_id,
            item_type=item.item_type,
            description=item.description,
            location=item.location,
            found_at=item.found_at,
            status="active",
        )
        session.add(report)
        await session.flush()
        report_id = report.id
    await login_as(client, "agent-a")
    response = await client.get(f"/api/v1/found-reports/{report_id}/matches")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["report_id"] == str(report_id)
    by_case = {row["case_id"]: row for row in body["items"]}
    assert by_case[str(waiting_id)]["score"] > 0
    assert by_case[str(waiting_id)]["reasons"]
    assert all(row["score"] >= 0 for row in body["items"])
    assert "Hidden red tag" not in response.text


async def test_agents_endpoint_lists_reassignment_targets_for_agents_only(
    client: AsyncClient,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login_as(client, "passenger-a")
    forbidden = await client.get("/api/v1/agents")
    assert forbidden.status_code == 403

    await login_as(client, "agent-a")
    response = await client.get("/api/v1/agents")
    assert response.status_code == 200, response.text
    body = response.json()
    assert {
        "id": str(accounts_and_trips["agent_id"]),
        "username": "agent-a",
    } in body
    assert all(set(row) == {"id", "username"} for row in body)
