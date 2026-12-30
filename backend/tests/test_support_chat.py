from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import select

from app.database.base import Base
from app.models.case import Case
from app.models.message import Message
from app.models.realtime_event import RealtimeEvent
from app.models.trip import Trip
from app.models.user import User
from app.models.vehicle import Vehicle
from app.modules.auth.security import hash_password

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def chat_support_data(session_factory) -> dict[str, UUID]:
    async with session_factory() as session:
        connection = await session.connection()
        await connection.run_sync(Base.metadata.create_all)
        passenger = User(
            username="chat-passenger",
            password_hash=hash_password("passenger-password"),
            role="passenger",
        )
        agent = User(
            username="chat-agent",
            password_hash=hash_password("agent-password"),
            role="agent",
        )
        other_agent = User(
            username="chat-other-agent",
            password_hash=hash_password("other-agent-password"),
            role="agent",
        )
        admin = User(
            username="chat-admin",
            password_hash=hash_password("admin-password"),
            role="admin",
        )
        vehicle = Vehicle(model="Sedan", plate_number="CHAT-TEST")
        session.add_all([passenger, agent, other_agent, admin, vehicle])
        await session.flush()
        trip = Trip(
            passenger_id=passenger.id,
            vehicle_id=vehicle.id,
            driver_name="Test driver",
            started_at=datetime(2025, 1, 1, 19, 24, tzinfo=timezone.utc),
        )
        session.add(trip)
        await session.flush()
        case = Case(
            passenger_id=passenger.id,
            trip_id=trip.id,
            assigned_agent_id=agent.id,
            tracking_code="RY-CHAT01",
            item_type="bag",
            description="Missing bag",
            status="in_progress",
        )
        unassigned_case = Case(
            passenger_id=passenger.id,
            trip_id=trip.id,
            tracking_code="RY-CHAT02",
            item_type="documents",
            description="Missing documents",
            status="waiting_agent",
        )
        session.add_all([case, unassigned_case])
        await session.flush()
        session.add_all(
            [
                Message(
                    case_id=case.id,
                    sender_id=passenger.id,
                    role="passenger",
                    visibility="public",
                    content="I lost a blue bag",
                    client_message_id=str(uuid4()),
                    stream_status="completed",
                ),
                Message(
                    case_id=case.id,
                    sender_id=agent.id,
                    role="agent",
                    visibility="internal",
                    content="Seed private note",
                    client_message_id=str(uuid4()),
                    stream_status="completed",
                ),
            ]
        )
        await session.commit()
        return {
            "passenger_id": passenger.id,
            "agent_id": agent.id,
            "other_agent_id": other_agent.id,
            "admin_id": admin.id,
            "case_id": case.id,
            "unassigned_case_id": unassigned_case.id,
        }


async def login(client: AsyncClient, username: str, password: str) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200


async def test_public_history_excludes_internal_notes_for_every_role(
    client: AsyncClient, chat_support_data: dict[str, UUID]
) -> None:
    case_id = chat_support_data["case_id"]
    for username, password in (
        ("chat-agent", "agent-password"),
        ("chat-admin", "admin-password"),
        ("chat-passenger", "passenger-password"),
    ):
        await login(client, username, password)
        response = await client.get(f"/api/v1/cases/{case_id}/messages")
        assert response.status_code == 200
        assert [item["content"] for item in response.json()["items"]] == [
            "I lost a blue bag"
        ]


async def test_assigned_agent_reply_is_public_and_idempotent(
    client: AsyncClient,
    session_factory,
    chat_support_data: dict[str, UUID],
) -> None:
    await login(client, "chat-agent", "agent-password")
    url = f"/api/v1/cases/{chat_support_data['case_id']}/messages"
    payload = {"content": "We are checking", "client_message_id": str(uuid4())}
    first = await client.post(url, json=payload)
    replay = await client.post(url, json=payload)
    assert first.status_code == replay.status_code == 201
    assert first.json()["id"] == replay.json()["id"]
    assert first.json()["role"] == "agent"
    assert first.json()["content"] == payload["content"]

    history = await client.get(url)
    assert [item["content"] for item in history.json()["items"]] == [
        payload["content"],
        "I lost a blue bag",
    ]
    async with session_factory() as session:
        rows = list(
            await session.scalars(
                select(Message).where(
                    Message.case_id == chat_support_data["case_id"],
                    Message.client_message_id == payload["client_message_id"],
                )
            )
        )
        assert len(rows) == 1

    conflict = await client.post(
        url,
        json={**payload, "content": "Different reply"},
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "CLIENT_MESSAGE_ID_CONFLICT"


async def test_only_current_assigned_agent_can_send_public_replies(
    client: AsyncClient, chat_support_data: dict[str, UUID]
) -> None:
    url = f"/api/v1/cases/{chat_support_data['case_id']}/messages"
    await login(client, "chat-other-agent", "other-agent-password")
    denied = await client.post(
        url,
        json={"content": "No access", "client_message_id": str(uuid4())},
    )
    assert denied.status_code == 404
    await login(client, "chat-admin", "admin-password")
    admin_denied = await client.post(
        url,
        json={"content": "No access", "client_message_id": str(uuid4())},
    )
    assert admin_denied.status_code == 403
    await login(client, "chat-agent", "agent-password")
    unassigned = await client.post(
        f"/api/v1/cases/{chat_support_data['unassigned_case_id']}/messages",
        json={"content": "Not assigned", "client_message_id": str(uuid4())},
    )
    assert unassigned.status_code == 404


async def test_internal_notes_are_separate_agent_written_and_admin_read_only(
    client: AsyncClient, chat_support_data: dict[str, UUID]
) -> None:
    case_id = chat_support_data["case_id"]
    await login(client, "chat-agent", "agent-password")
    add_url = f"/api/v1/cases/{case_id}/internal-notes"
    payload = {"content": "Check depot inventory", "client_message_id": str(uuid4())}
    created = await client.post(add_url, json=payload)
    assert created.status_code == 201
    assert created.json()["author_username"] == "chat-agent"

    notes = await client.get(add_url)
    assert notes.status_code == 200
    assert notes.json()["total"] == 2
    assert {item["content"] for item in notes.json()["items"]} == {
        "Seed private note",
        payload["content"],
    }
    public = await client.get(f"/api/v1/cases/{case_id}/messages")
    assert all("private" not in item["content"] for item in public.json()["items"])
    assert payload["content"] not in {item["content"] for item in public.json()["items"]}

    await login(client, "chat-passenger", "passenger-password")
    forbidden_read = await client.get(add_url)
    forbidden_write = await client.post(
        add_url,
        json={"content": "Passenger note", "client_message_id": str(uuid4())},
    )
    assert forbidden_read.status_code == forbidden_write.status_code == 403

    await login(client, "chat-admin", "admin-password")
    admin_notes = await client.get(add_url)
    admin_write = await client.post(
        add_url,
        json={"content": "Admin note", "client_message_id": str(uuid4())},
    )
    assert admin_notes.status_code == 200
    assert admin_write.status_code == 403


async def test_internal_notes_empty_state_uses_empty_paginated_envelope(
    client: AsyncClient, chat_support_data: dict[str, UUID]
) -> None:
    await login(client, "chat-agent", "agent-password")
    # The unassigned case has no notes, but remains readable by support users.
    response = await client.get(
        f"/api/v1/cases/{chat_support_data['unassigned_case_id']}/internal-notes"
    )
    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0, "page": 1, "page_size": 10}


async def test_agent_reply_and_internal_note_emit_events_without_replay_duplicates(
    client: AsyncClient,
    session_factory,
    chat_support_data: dict[str, UUID],
) -> None:
    case_id = chat_support_data["case_id"]
    await login(client, "chat-agent", "agent-password")
    reply_payload = {"content": "Public reply", "client_message_id": str(uuid4())}
    reply_url = f"/api/v1/cases/{case_id}/messages"
    first_reply = await client.post(reply_url, json=reply_payload)
    replay_reply = await client.post(reply_url, json=reply_payload)
    assert first_reply.status_code == replay_reply.status_code == 201

    note_payload = {"content": "Private note", "client_message_id": str(uuid4())}
    note_url = f"/api/v1/cases/{case_id}/internal-notes"
    first_note = await client.post(note_url, json=note_payload)
    replay_note = await client.post(note_url, json=note_payload)
    assert first_note.status_code == replay_note.status_code == 201

    async with session_factory() as session:
        events = list(
            await session.scalars(
                select(RealtimeEvent)
                .where(RealtimeEvent.case_id == case_id)
                .order_by(RealtimeEvent.outbox_id)
            )
        )
    assert [event.event_type for event in events] == [
        "message.created",
        "message.created",
    ]
    assert [event.visibility for event in events] == ["public", "internal"]
    public_message = events[0].payload["message"]
    internal_message = events[1].payload["message"]
    assert public_message["id"] == first_reply.json()["id"]
    assert public_message["role"] == "agent"
    assert "visibility" not in public_message
    assert internal_message["id"] == first_note.json()["id"]
    assert internal_message["visibility"] == "internal"
    assert internal_message["content"] == "Private note"
