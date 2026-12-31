from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import select

from app.database.base import Base
from app.models.case import Case
from app.models.case_history import CaseHistory
from app.models.realtime_event import RealtimeEvent
from app.models.trip import Trip
from app.models.user import User
from app.models.vehicle import Vehicle
from app.modules.auth.security import hash_password

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def support_data(session_factory) -> dict[str, UUID]:
    async with session_factory() as session:
        connection = await session.connection()
        await connection.run_sync(Base.metadata.create_all)

        passenger = User(
            username="support-passenger",
            password_hash=hash_password("passenger-password"),
            role="passenger",
        )
        agent_a = User(
            username="support-agent-a",
            password_hash=hash_password("agent-a-password"),
            role="agent",
        )
        agent_b = User(
            username="support-agent-b",
            password_hash=hash_password("agent-b-password"),
            role="agent",
        )
        admin = User(
            username="support-admin",
            password_hash=hash_password("admin-password"),
            role="admin",
        )
        vehicle = Vehicle(model="Sedan", plate_number="SUPPORT-TEST")
        session.add_all([passenger, agent_a, agent_b, admin, vehicle])
        await session.flush()

        trip = Trip(
            passenger_id=passenger.id,
            vehicle_id=vehicle.id,
            driver_name="Test driver",
            started_at=datetime(2025, 1, 1, 19, 24, tzinfo=timezone.utc),
        )
        session.add(trip)
        await session.flush()

        cases = [
            Case(
                passenger_id=passenger.id,
                trip_id=trip.id,
                tracking_code="RY-111111",
                item_type="bag",
                description="AI handling bag case",
                status="ai_handling",
            ),
            Case(
                passenger_id=passenger.id,
                trip_id=trip.id,
                tracking_code="RY-222222",
                item_type="documents",
                description="Waiting documents case",
                status="waiting_agent",
            ),
            Case(
                passenger_id=passenger.id,
                trip_id=trip.id,
                assigned_agent_id=agent_a.id,
                tracking_code="RY-333333",
                item_type="electronics",
                description="Agent A case",
                status="in_progress",
            ),
            Case(
                passenger_id=passenger.id,
                trip_id=trip.id,
                assigned_agent_id=agent_b.id,
                tracking_code="RY-444444",
                item_type="clothing",
                description="Agent B case",
                status="in_progress",
            ),
            Case(
                passenger_id=passenger.id,
                trip_id=trip.id,
                assigned_agent_id=agent_b.id,
                tracking_code="RY-555555",
                item_type="other",
                description="Closed case",
                status="closed",
            ),
        ]
        session.add_all(cases)
        await session.commit()
        return {
            "passenger_id": passenger.id,
            "agent_a_id": agent_a.id,
            "agent_b_id": agent_b.id,
            "admin_id": admin.id,
            "trip_id": trip.id,
            "ai_case_id": cases[0].id,
            "waiting_case_id": cases[1].id,
            "agent_a_case_id": cases[2].id,
            "agent_b_case_id": cases[3].id,
            "closed_case_id": cases[4].id,
        }


async def login_as(client: AsyncClient, username: str, password: str) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200


async def test_agent_queues_include_ai_handling_and_support_filters(
    client: AsyncClient, support_data: dict[str, UUID]
) -> None:
    await login_as(client, "support-agent-a", "agent-a-password")

    waiting = await client.get("/api/v1/cases?queue=waiting")
    assigned = await client.get("/api/v1/cases?queue=assigned")
    closed = await client.get("/api/v1/cases?queue=closed")
    searched = await client.get(
        "/api/v1/cases?queue=waiting&tracking_code=1111&item_type=BAG"
    )

    assert waiting.status_code == 200
    assert {item["id"] for item in waiting.json()["items"]} == {
        str(support_data["ai_case_id"]),
        str(support_data["waiting_case_id"]),
    }
    assert [item["id"] for item in assigned.json()["items"]] == [
        str(support_data["agent_a_case_id"])
    ]
    assert [item["id"] for item in closed.json()["items"]] == [
        str(support_data["closed_case_id"])
    ]
    assert [item["id"] for item in searched.json()["items"]] == [
        str(support_data["ai_case_id"])
    ]
    assert searched.json()["items"][0]["passenger"] == {
        "id": str(support_data["passenger_id"]),
        "username": "support-passenger",
    }


async def test_agent_and_admin_can_read_support_case_details(
    client: AsyncClient, support_data: dict[str, UUID]
) -> None:
    await login_as(client, "support-agent-a", "agent-a-password")
    agent_response = await client.get(
        f"/api/v1/cases/{support_data['ai_case_id']}"
    )
    assert agent_response.status_code == 200
    assert agent_response.json()["passenger"]["username"] == "support-passenger"
    assert agent_response.json()["trip"]["vehicle"]["plate_number"] == "SUPPORT-TEST"

    await login_as(client, "support-admin", "admin-password")
    admin_response = await client.get(
        f"/api/v1/cases/{support_data['ai_case_id']}"
    )
    assert admin_response.status_code == 200


async def test_agent_claim_is_idempotent_and_moves_case_out_of_ai_queue(
    client: AsyncClient,
    session_factory,
    support_data: dict[str, UUID],
) -> None:
    await login_as(client, "support-agent-a", "agent-a-password")
    key = str(uuid4())
    url = f"/api/v1/cases/{support_data['ai_case_id']}/claim"
    payload = {"idempotency_key": key}

    first = await client.post(url, json=payload)
    replay = await client.post(url, json=payload)

    assert first.status_code == replay.status_code == 200
    assert first.json()["status"] == "in_progress"
    assert first.json()["assigned_operator"]["id"] == str(support_data["agent_a_id"])
    assert first.json()["revision"] == replay.json()["revision"] == 1
    waiting = await client.get("/api/v1/cases?queue=waiting")
    assert all(item["id"] != str(support_data["ai_case_id"]) for item in waiting.json()["items"])
    await login_as(client, "support-agent-b", "agent-b-password")
    losing_claim = await client.post(
        url,
        json={"idempotency_key": str(uuid4())},
    )
    assert losing_claim.status_code == 409

    async with session_factory() as session:
        events = list(
            await session.scalars(
                select(CaseHistory).where(
                    CaseHistory.case_id == support_data["ai_case_id"],
                    CaseHistory.event_type == "case_claimed",
                )
            )
        )
        assert len(events) == 1
        assert events[0].actor_id == support_data["agent_a_id"]


async def test_admin_assignment_records_actor_and_reassignment_reason(
    client: AsyncClient,
    session_factory,
    support_data: dict[str, UUID],
) -> None:
    await login_as(client, "support-admin", "admin-password")
    case_id = support_data["waiting_case_id"]
    first_key = str(uuid4())
    first = await client.post(
        f"/api/v1/cases/{case_id}/assign",
        json={"agent_id": str(support_data["agent_b_id"]), "idempotency_key": first_key},
    )
    first_replay = await client.post(
        f"/api/v1/cases/{case_id}/assign",
        json={"agent_id": str(support_data["agent_b_id"]), "idempotency_key": first_key},
    )
    second = await client.post(
        f"/api/v1/cases/{case_id}/assign",
        json={
            "agent_id": str(support_data["agent_a_id"]),
            "idempotency_key": str(uuid4()),
            "reason": "Coverage change",
        },
    )

    assert first.status_code == 200
    assert first_replay.status_code == 200
    assert first_replay.json()["revision"] == first.json()["revision"]
    assert second.status_code == 200
    assert second.json()["assigned_operator"]["id"] == str(support_data["agent_a_id"])
    assert second.json()["revision"] == 2
    old_replay = await client.post(
        f"/api/v1/cases/{case_id}/assign",
        json={"agent_id": str(support_data["agent_b_id"]), "idempotency_key": first_key},
    )
    assert old_replay.status_code == 200
    assert old_replay.json()["assigned_operator"]["id"] == str(support_data["agent_a_id"])
    assert old_replay.json()["revision"] == 2
    admin_history = await client.get(f"/api/v1/cases/{case_id}/history")
    assert admin_history.status_code == 200
    assert admin_history.json()["total"] == 2
    async with session_factory() as session:
        history = list(
            await session.scalars(
                select(CaseHistory).where(CaseHistory.case_id == case_id)
            )
        )
        assigned = next(entry for entry in history if entry.event_type == "case_assigned")
        reassigned = next(entry for entry in history if entry.event_type == "case_reassigned")
        assert len(history) == 2
        assert assigned.to_agent_id == support_data["agent_b_id"]
        assert reassigned.actor_id == support_data["admin_id"]
        assert reassigned.from_agent_id == support_data["agent_b_id"]
        assert reassigned.to_agent_id == support_data["agent_a_id"]
        assert reassigned.reason == "Coverage change"

    await login_as(client, "support-agent-b", "agent-b-password")
    denied_history = await client.get(f"/api/v1/cases/{case_id}/history")
    assert denied_history.status_code == 404
    assert denied_history.json()["error"]["code"] == "CASE_NOT_FOUND"


async def test_non_admin_cannot_assign_and_passenger_routes_stay_owned(
    client: AsyncClient, support_data: dict[str, UUID]
) -> None:
    await login_as(client, "support-agent-a", "agent-a-password")
    denied = await client.post(
        f"/api/v1/cases/{support_data['waiting_case_id']}/assign",
        json={"agent_id": str(support_data["agent_b_id"]), "idempotency_key": str(uuid4())},
    )
    assert denied.status_code == 403

    await login_as(client, "support-passenger", "passenger-password")
    own = await client.get("/api/v1/cases")
    support_filter = await client.get("/api/v1/cases?queue=waiting")
    assert own.status_code == 200
    assert all("passenger" not in item for item in own.json()["items"])
    assert support_filter.status_code == 200
    assert [item["id"] for item in support_filter.json()["items"]] == [
        item["id"] for item in own.json()["items"]
    ]


async def test_claim_and_assign_emit_revisioned_events_without_replay_duplicates(
    client: AsyncClient,
    session_factory,
    support_data: dict[str, UUID],
) -> None:
    await login_as(client, "support-agent-a", "agent-a-password")
    claim_url = f"/api/v1/cases/{support_data['ai_case_id']}/claim"
    claim_payload = {"idempotency_key": str(uuid4())}
    first = await client.post(claim_url, json=claim_payload)
    replay = await client.post(claim_url, json=claim_payload)
    assert first.status_code == replay.status_code == 200
    assert first.json()["revision"] == replay.json()["revision"] == 1

    async with session_factory() as session:
        events = list(
            await session.scalars(
                select(RealtimeEvent)
                .where(RealtimeEvent.case_id == support_data["ai_case_id"])
                .order_by(RealtimeEvent.outbox_id)
            )
        )
    assert [event.event_type for event in events] == [
        "case.assignment_changed",
        "case.status_changed",
    ]
    assert events[0].payload == {
        "assigned_agent": {
            "id": str(support_data["agent_a_id"]),
            "username": "support-agent-a",
        },
        "previous_assigned_agent_id": None,
        "revision": 1,
    }
    assert events[1].payload == {"status": "in_progress", "revision": 1}

    await login_as(client, "support-admin", "admin-password")
    case_id = support_data["waiting_case_id"]
    assigned = await client.post(
        f"/api/v1/cases/{case_id}/assign",
        json={
            "agent_id": str(support_data["agent_b_id"]),
            "idempotency_key": str(uuid4()),
        },
    )
    assert assigned.status_code == 200
    async with session_factory() as session:
        events = list(
            await session.scalars(
                select(RealtimeEvent)
                .where(RealtimeEvent.case_id == case_id)
                .order_by(RealtimeEvent.outbox_id)
            )
        )
    assert [event.event_type for event in events] == [
        "case.assignment_changed",
        "case.status_changed",
    ]
    assert events[0].payload["assigned_agent"]["id"] == str(
        support_data["agent_b_id"]
    )
    assert events[0].payload["revision"] == 1


async def test_reassignment_records_previous_agent_once_and_rejects_same_agent(
    client: AsyncClient,
    session_factory,
    support_data: dict[str, UUID],
) -> None:
    case_id = support_data["waiting_case_id"]
    await login_as(client, "support-agent-a", "agent-a-password")
    claimed = await client.post(
        f"/api/v1/cases/{case_id}/claim",
        json={"idempotency_key": str(uuid4())},
    )
    assert claimed.status_code == 200

    await login_as(client, "support-admin", "admin-password")
    assign_key = str(uuid4())
    reassigned = await client.post(
        f"/api/v1/cases/{case_id}/assign",
        json={
            "agent_id": str(support_data["agent_b_id"]),
            "idempotency_key": assign_key,
            "reason": "Shift handover",
        },
    )
    replay = await client.post(
        f"/api/v1/cases/{case_id}/assign",
        json={
            "agent_id": str(support_data["agent_b_id"]),
            "idempotency_key": assign_key,
            "reason": "Shift handover",
        },
    )
    same_agent = await client.post(
        f"/api/v1/cases/{case_id}/assign",
        json={
            "agent_id": str(support_data["agent_b_id"]),
            "idempotency_key": str(uuid4()),
            "reason": "No actual change",
        },
    )

    assert reassigned.status_code == replay.status_code == 200
    assert same_agent.status_code == 409
    assert same_agent.json()["error"]["code"] == "CASE_ALREADY_ASSIGNED"

    async with session_factory() as session:
        events = list(
            await session.scalars(
                select(RealtimeEvent)
                .where(RealtimeEvent.case_id == case_id)
                .order_by(RealtimeEvent.outbox_id)
            )
        )
    assert [event.event_type for event in events] == [
        "case.assignment_changed",
        "case.status_changed",
        "case.assignment_changed",
    ]
    assert events[0].payload["previous_assigned_agent_id"] is None
    assert events[0].payload["assigned_agent"]["id"] == str(
        support_data["agent_a_id"]
    )
    assert events[2].payload["previous_assigned_agent_id"] == str(
        support_data["agent_a_id"]
    )
    assert events[2].payload["assigned_agent"]["id"] == str(
        support_data["agent_b_id"]
    )
