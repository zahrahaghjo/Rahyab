import re
from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import func, select

from app.models.case import Case
from app.models.message import Message
from app.models.realtime_event import RealtimeEvent
from app.modules.cases import service as case_service

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture(autouse=True)
async def case_tables(session_factory) -> None:
    async with session_factory() as session:
        connection = await session.connection()
        for table in (Case.__table__, Message.__table__, RealtimeEvent.__table__):
            await connection.run_sync(
                lambda sync_connection, current=table: current.create(
                    sync_connection, checkfirst=True
                )
            )
        await session.commit()


async def login_as(client: AsyncClient, username: str, password: str) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200


def create_payload(trip_id: UUID, **overrides):
    payload = {
        "trip_id": str(trip_id),
        "item_type": "bag",
        "description": "Lost black backpack",
        "client_message_id": str(uuid4()),
    }
    payload.update(overrides)
    return payload


async def test_passenger_can_create_case_with_initial_message(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login_as(client, "passenger-a", "passenger-a-password")
    payload = create_payload(accounts_and_trips["passenger_a_shared_trip_id"])

    response = await client.post("/api/v1/cases", json=payload)

    assert response.status_code == 201
    body = response.json()
    assert re.fullmatch(r"RY-\d{6}", body["tracking_code"])
    assert body["trip_id"] == payload["trip_id"]
    assert body["title"] == "کوله پشتی و کیف"
    assert body["item_type"] == "bag"
    assert body["description"] == payload["description"]
    assert body["status"] == "ai_handling"
    assert body["assigned_operator"] is None
    assert body["revision"] == 0
    assert body["created_at"]
    assert body["updated_at"]

    async with session_factory() as session:
        message = await session.scalar(
            select(Message)
            .where(Message.case_id == UUID(body["id"]))
            .order_by(Message.created_at.asc(), Message.id.asc())
        )
        assert message is not None
        assert message.role == "passenger"
        assert message.visibility == "public"
        assert message.sender_id == accounts_and_trips["passenger_a_id"]
        assert message.content == payload["description"]
        assert message.client_message_id == payload["client_message_id"]
        assert message.stream_status == "completed"

        events = list(
            await session.scalars(
                select(RealtimeEvent).where(
                    RealtimeEvent.case_id == UUID(body["id"])
                )
            )
        )
        assert [event.event_type for event in events] == ["case.created"]
        assert events[0].visibility == "public"
        assert events[0].sequence is None
        assert events[0].published_at is None
        created_case = events[0].payload["case"]
        assert created_case["id"] == body["id"]
        assert created_case["tracking_code"] == body["tracking_code"]
        assert created_case["passenger"] == {
            "id": str(accounts_and_trips["passenger_a_id"]),
            "username": "passenger-a",
        }

    messages_response = await client.get(
        f"/api/v1/cases/{body['id']}/messages?page=1&page_size=100"
    )
    assert messages_response.status_code == 200
    messages = messages_response.json()
    assert messages["total"] == 1
    assert messages["items"][0]["role"] == "passenger"
    assert messages["items"][0]["content"] == payload["description"]
    assert messages["items"][0]["client_message_id"] == payload["client_message_id"]


async def test_cannot_create_case_for_another_passengers_trip(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login_as(client, "passenger-a", "passenger-a-password")
    payload = create_payload(accounts_and_trips["passenger_b_shared_trip_id"])

    response = await client.post("/api/v1/cases", json=payload)

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "TRIP_NOT_FOUND"
    async with session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(Case)) == 0
        assert (
            await session.scalar(select(func.count()).select_from(RealtimeEvent))
            == 0
        )


async def test_case_creation_is_idempotent_for_same_key_and_payload(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login_as(client, "passenger-a", "passenger-a-password")
    payload = create_payload(accounts_and_trips["passenger_a_shared_trip_id"])

    first = await client.post("/api/v1/cases", json=payload)
    retry = await client.post("/api/v1/cases", json=payload)

    assert first.status_code == 201
    assert retry.status_code == 201
    assert retry.json()["id"] == first.json()["id"]
    assert retry.json()["tracking_code"] == first.json()["tracking_code"]
    async with session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(Case)) == 1
        assert await session.scalar(select(func.count()).select_from(Message)) == 1
        assert (
            await session.scalar(select(func.count()).select_from(RealtimeEvent))
            == 1
        )


async def test_reusing_case_creation_key_with_different_payload_conflicts(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login_as(client, "passenger-a", "passenger-a-password")
    payload = create_payload(accounts_and_trips["passenger_a_shared_trip_id"])
    first = await client.post("/api/v1/cases", json=payload)
    assert first.status_code == 201

    conflicting = await client.post(
        "/api/v1/cases",
        json={**payload, "description": "Different description"},
    )

    assert conflicting.status_code == 409
    assert conflicting.json()["error"]["code"] == "CLIENT_MESSAGE_ID_CONFLICT"
    async with session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(Case)) == 1


async def test_case_creation_rolls_back_when_initial_message_fails(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
    monkeypatch,
) -> None:
    await login_as(client, "passenger-a", "passenger-a-password")
    payload = create_payload(accounts_and_trips["passenger_a_shared_trip_id"])

    def fail_message(*args, **kwargs):
        raise RuntimeError("Simulated initial message failure")

    monkeypatch.setattr(case_service, "_build_initial_message", fail_message)

    with pytest.raises(RuntimeError, match="Simulated initial message failure"):
        await client.post("/api/v1/cases", json=payload)

    async with session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(Case)) == 0
        assert await session.scalar(select(func.count()).select_from(Message)) == 0
        assert (
            await session.scalar(select(func.count()).select_from(RealtimeEvent))
            == 0
        )


async def test_list_cases_is_owned_paginated_and_includes_operator(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    async with session_factory() as session:
        older = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Older case",
            tracking_code="RY-110001",
            client_message_id="case-key-old",
            created_at=datetime(2025, 1, 1, 10, 0, tzinfo=timezone.utc),
            updated_at=datetime(2025, 1, 1, 10, 0, tzinfo=timezone.utc),
        )
        newer = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=accounts_and_trips["passenger_a_other_trip_id"],
            assigned_agent_id=accounts_and_trips["agent_id"],
            item_type="documents",
            description="Newer case",
            tracking_code="RY-110002",
            client_message_id="case-key-new",
            created_at=datetime(2025, 1, 2, 10, 0, tzinfo=timezone.utc),
            updated_at=datetime(2025, 1, 2, 11, 0, tzinfo=timezone.utc),
        )
        other_passenger_case = Case(
            passenger_id=accounts_and_trips["passenger_b_id"],
            trip_id=accounts_and_trips["passenger_b_shared_trip_id"],
            item_type="bag",
            description="Another passenger case",
            tracking_code="RY-110003",
            client_message_id="case-key-other",
            created_at=datetime(2025, 1, 3, 10, 0, tzinfo=timezone.utc),
            updated_at=datetime(2025, 1, 3, 10, 0, tzinfo=timezone.utc),
        )
        session.add_all([older, newer, other_passenger_case])
        await session.commit()

    await login_as(client, "passenger-a", "passenger-a-password")
    first_page = await client.get("/api/v1/cases?page=1&page_size=1")
    second_page = await client.get("/api/v1/cases?page=2&page_size=1")

    assert first_page.status_code == 200
    body = first_page.json()
    assert body["total"] == 2
    assert body["page"] == 1
    assert body["page_size"] == 1
    assert body["items"][0]["id"] == str(newer.id)
    assert body["items"][0]["title"] == "مدارک"
    assert body["items"][0]["assigned_operator"] == {
        "id": str(accounts_and_trips["agent_id"]),
        "username": "agent-a",
    }
    assert second_page.status_code == 200
    assert second_page.json()["items"][0]["id"] == str(older.id)
    assert second_page.json()["items"][0]["assigned_operator"] is None
    assert all(
        item["id"] != str(other_passenger_case.id)
        for item in first_page.json()["items"] + second_page.json()["items"]
    )


async def test_case_detail_and_ownership(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    async with session_factory() as session:
        own_case = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            assigned_agent_id=accounts_and_trips["agent_id"],
            item_type="electronics",
            description="Lost headphones",
            tracking_code="RY-120001",
            client_message_id="detail-own-key",
        )
        other_case = Case(
            passenger_id=accounts_and_trips["passenger_b_id"],
            trip_id=accounts_and_trips["passenger_b_shared_trip_id"],
            item_type="bag",
            description="Other passenger case",
            tracking_code="RY-120002",
            client_message_id="detail-other-key",
        )
        session.add_all([own_case, other_case])
        await session.commit()

    await login_as(client, "passenger-a", "passenger-a-password")
    response = await client.get(f"/api/v1/cases/{own_case.id}")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(own_case.id)
    assert body["tracking_code"] == "RY-120001"
    assert body["title"] == "لوازم الکترونیکی"
    assert body["status"] == "ai_handling"
    assert body["assigned_operator"] == {
        "id": str(accounts_and_trips["agent_id"]),
        "username": "agent-a",
    }
    assert body["trip"]["id"] == str(
        accounts_and_trips["passenger_a_shared_trip_id"]
    )
    assert body["trip"]["vehicle"]["model"] == "Sedan"
    assert body["trip"]["vehicle"]["plate_number"] == "TEST-SHARED"
    assert body["trip"]["driver_name"] == "Driver Shared"
    assert body["trip"]["started_at"]

    hidden = await client.get(f"/api/v1/cases/{other_case.id}")
    missing = await client.get(f"/api/v1/cases/{uuid4()}")
    assert hidden.status_code == 404
    assert hidden.json()["error"]["code"] == "CASE_NOT_FOUND"
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "CASE_NOT_FOUND"


async def test_messages_hide_internal_notes_and_check_ownership(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    await login_as(client, "passenger-a", "passenger-a-password")
    payload = create_payload(accounts_and_trips["passenger_a_shared_trip_id"])
    created = await client.post("/api/v1/cases", json=payload)
    assert created.status_code == 201
    case_id = created.json()["id"]

    async with session_factory() as session:
        session.add(
            Message(
                case_id=UUID(case_id),
                sender_id=accounts_and_trips["agent_id"],
                role="agent",
                visibility="internal",
                content="Private internal note",
            )
        )
        await session.commit()

    messages = await client.get(f"/api/v1/cases/{case_id}/messages")
    assert messages.status_code == 200
    body = messages.json()
    assert body["total"] == 1
    assert body["items"][0]["content"] == payload["description"]
    assert "Private internal note" not in messages.text

    await login_as(client, "passenger-b", "passenger-b-password")
    denied = await client.get(f"/api/v1/cases/{case_id}/messages")
    assert denied.status_code == 404
    assert denied.json()["error"]["code"] == "CASE_NOT_FOUND"
