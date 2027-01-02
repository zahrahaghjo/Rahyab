import asyncio
import os
from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateSchema, DropSchema
from sqlalchemy.pool import StaticPool

from app.database.base import Base
from app.main import app
from app.models import (
    Case,
    CaseHistory,
    FoundItem,
    FoundReport,
    Message,
    RealtimeEvent,
    Reservation,
    Trip,
    User,
)
from app.modules.auth.security import hash_password
from app.modules.reservations import service as reservation_service

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def session_factory(monkeypatch):
    url = os.getenv("TEST_DATABASE_URL")
    schema = "reservation_test_" + uuid4().hex if url else None
    engine = (
        create_async_engine(url, execution_options={"schema_translate_map": {None: schema}})
        if url
        else create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool)
    )
    try:
        async with engine.begin() as connection:
            if schema:
                await connection.execute(CreateSchema(schema))
            await connection.run_sync(Base.metadata.create_all)
        factory = async_sessionmaker(engine, expire_on_commit=False)
        try:
            yield factory
        finally:
            if schema:
                async with engine.begin() as connection:
                    await connection.execute(DropSchema(schema, cascade=True))
    finally:
        await engine.dispose()


async def login_as(client: AsyncClient, username: str, password: str) -> None:
    response = await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200


async def make_case_and_item(session_factory, agent_id: UUID, passenger_id: UUID, trip_id: UUID):
    async with session_factory.begin() as session:
        trip = await session.get(Trip, trip_id)
        case = Case(
            passenger_id=passenger_id,
            trip_id=trip_id,
            assigned_agent_id=agent_id,
            item_type="electronics",
            description="Lost earbuds",
            status="in_progress",
        )
        item = FoundItem(
            vehicle_id=trip.vehicle_id,
            item_type="electronics",
            description="Earbud case",
            location="Rear seat",
            private_marker="Blue triangle sticker",
            found_at=datetime.now(timezone.utc),
        )
        session.add_all([case, item])
        await session.flush()
        return case.id, item.id


async def reserve_item(client, case_id: UUID, item_id: UUID, key: UUID | None = None):
    return await client.post(
        "/api/v1/reservations",
        json={
            "case_id": str(case_id),
            "found_item_id": str(item_id),
            "reason": "Passenger description matches",
            "idempotency_key": str(key or uuid4()),
        },
    )


async def test_only_one_concurrent_reservation_wins(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    if session_factory.kw["bind"].dialect.name != "postgresql":
        pytest.skip("Concurrent reservation locking requires PostgreSQL")
    first_case, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    second_case, _ = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_b_id"],
        accounts_and_trips["passenger_b_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")

    first, second = await asyncio.gather(
        reserve_item(client, first_case, item_id),
        reserve_item(client, second_case, item_id),
    )

    assert sorted([first.status_code, second.status_code]) == [201, 409]
    assert any(
        response.status_code == 409
        and response.json()["error"]["code"] in {"ITEM_ALREADY_RESERVED", "RESERVATION_CONFLICT"}
        for response in (first, second)
    )
    async with session_factory() as session:
        active = list(
            await session.scalars(
                select(Reservation).where(
                    Reservation.found_item_id == item_id,
                    Reservation.status == "active",
                )
            )
        )
        item = await session.get(FoundItem, item_id)
        assert len(active) == 1
        assert item.status == "reserved"


async def test_only_one_concurrent_agent_claim_wins(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    if session_factory.kw["bind"].dialect.name != "postgresql":
        pytest.skip("Concurrent case locking requires PostgreSQL")

    async with session_factory.begin() as session:
        second_agent = User(
            username="agent-claim-race",
            password_hash=hash_password("agent-claim-password"),
            role="agent",
        )
        case = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Concurrent claim case",
            status="ai_handling",
        )
        session.add_all([second_agent, case])
        await session.flush()
        case_id = case.id

    first_client = AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
        headers={"Origin": "http://localhost:5173"},
    )
    second_client = AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
        headers={"Origin": "http://localhost:5173"},
    )
    try:
        await login_as(client, "agent-a", "agent-a-password")
        await login_as(first_client, "agent-a", "agent-a-password")
        await login_as(second_client, "agent-claim-race", "agent-claim-password")
        first, second = await asyncio.gather(
            first_client.post(
                f"/api/v1/cases/{case_id}/claim",
                json={"idempotency_key": str(uuid4())},
            ),
            second_client.post(
                f"/api/v1/cases/{case_id}/claim",
                json={"idempotency_key": str(uuid4())},
            ),
        )
    finally:
        await first_client.aclose()
        await second_client.aclose()

    assert sorted([first.status_code, second.status_code]) == [200, 409]
    async with session_factory() as session:
        saved = await session.get(Case, case_id)
        events = list(
            await session.scalars(
                select(CaseHistory).where(
                    CaseHistory.case_id == case_id,
                    CaseHistory.event_type == "case_claimed",
                )
            )
        )
        realtime_events = list(
            await session.scalars(
                select(RealtimeEvent).where(
                    RealtimeEvent.case_id == case_id,
                    RealtimeEvent.event_type == "case.assignment_changed",
                )
            )
        )
        assert saved is not None
        assert saved.assigned_agent_id in {
            accounts_and_trips["agent_id"],
            second_agent.id,
        }
        assert len(events) == 1
        assert len(realtime_events) == 1


async def test_reserve_stores_active_source_report_id(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    async with session_factory.begin() as session:
        report = FoundReport(
            tracking_code="F-730091",
            found_item_id=item_id,
            vehicle_id=accounts_and_trips["shared_vehicle_id"],
            item_type="electronics",
            description="Earbud case",
            location="Rear seat",
            found_at=datetime.now(timezone.utc),
            status="active",
        )
        session.add(report)
        await session.flush()
        report_id = report.id

    await login_as(client, "agent-a", "agent-a-password")
    key = uuid4()
    first = await reserve_item(client, case_id, item_id, key)
    replay = await reserve_item(client, case_id, item_id, key)

    assert first.status_code == replay.status_code == 201
    assert UUID(first.json()["found_report_id"]) == report_id
    assert replay.json()["found_report_id"] == first.json()["found_report_id"]
    async with session_factory() as session:
        reservation = await session.get(Reservation, UUID(first.json()["id"]))
        assert reservation.found_report_id == report_id


async def test_reservation_replay_does_not_create_a_second_record(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    key = uuid4()

    first = await reserve_item(client, case_id, item_id, key)
    replay = await reserve_item(client, case_id, item_id, key)
    conflict = await client.post(
        "/api/v1/reservations",
        json={
            "case_id": str(case_id),
            "found_item_id": str(item_id),
            "reason": "Different reason",
            "idempotency_key": str(key),
        },
    )

    assert first.status_code == replay.status_code == 201
    assert first.json()["id"] == replay.json()["id"]
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "IDEMPOTENCY_KEY_CONFLICT"
    async with session_factory() as session:
        records = list(
            await session.scalars(
                select(Reservation).where(Reservation.case_id == case_id)
            )
        )
        assert len(records) == 1


async def test_stale_item_id_resolves_to_canonical_item_after_report_merge(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, source_item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    async with session_factory.begin() as session:
        target_item = FoundItem(
            vehicle_id=accounts_and_trips["other_vehicle_id"],
            item_type="electronics",
            description="Earbud case",
            location="Front seat",
            private_marker="Blue triangle sticker",
            found_at=datetime.now(timezone.utc),
        )
        session.add(target_item)
        await session.flush()
        source_report = FoundReport(
            tracking_code="F-710091",
            found_item_id=source_item_id,
            vehicle_id=accounts_and_trips["shared_vehicle_id"],
            item_type="electronics",
            description="Earbud case",
            location="Rear seat",
            found_at=datetime.now(timezone.utc),
            status="active",
        )
        target_report = FoundReport(
            tracking_code="F-820091",
            found_item_id=target_item.id,
            vehicle_id=target_item.vehicle_id,
            item_type="electronics",
            description="Earbud case",
            location="Front seat",
            found_at=target_item.found_at,
            status="active",
        )
        session.add_all([source_report, target_report])
        await session.flush()
        canonical_item_id = target_item.id
        target_report_id = target_report.id

    await login_as(client, "agent-a", "agent-a-password")
    merged = await client.post(
        "/api/v1/found-reports/merge",
        json={
            "source_tracking_code": "F-710091",
            "target_tracking_code": "F-820091",
            "reason": "Confirmed private clue",
        },
    )
    assert merged.status_code == 200, merged.text

    # Simulate a browser that still submits the item ID it loaded before merge.
    response = await reserve_item(client, case_id, source_item_id)
    assert response.status_code == 201, response.text
    assert UUID(response.json()["found_item_id"]) == canonical_item_id
    assert UUID(response.json()["found_report_id"]) == target_report_id
    async with session_factory() as session:
        source_item = await session.get(FoundItem, source_item_id)
        canonical_item = await session.get(FoundItem, canonical_item_id)
        reservation = await session.get(Reservation, UUID(response.json()["id"]))
        assert source_item.merged_into_item_id == canonical_item_id
        assert source_item.status == "free"
        assert canonical_item.status == "reserved"
        assert reservation.found_item_id == canonical_item_id


async def test_replaying_old_cancellation_does_not_release_new_reservation(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    first_case, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    second_case, _ = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_b_id"],
        accounts_and_trips["passenger_b_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    first = await reserve_item(client, first_case, item_id)
    first_reservation_id = first.json()["id"]
    cancel_body = {"reason": "Mismatch after inspection", "idempotency_key": str(uuid4())}

    cancelled = await client.post(
        f"/api/v1/reservations/{first_reservation_id}/cancel",
        json=cancel_body,
    )
    second = await reserve_item(client, second_case, item_id)
    replay = await client.post(
        f"/api/v1/reservations/{first_reservation_id}/cancel",
        json=cancel_body,
    )

    assert cancelled.status_code == 200
    assert second.status_code == 201, second.text
    assert replay.status_code == 200
    assert replay.json()["status"] == "cancelled"
    async with session_factory() as session:
        item = await session.get(FoundItem, item_id)
        active = await session.scalar(
            select(Reservation).where(
                Reservation.id == UUID(second.json()["id"]),
                Reservation.status == "active",
            )
        )
        assert item.status == "reserved"
        assert active is not None


async def test_handover_is_atomic_and_idempotent(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id)
    reservation_id = reserved.json()["id"]
    handover_body = {"idempotency_key": str(uuid4())}

    first = await client.post(
        f"/api/v1/reservations/{reservation_id}/handover",
        json=handover_body,
    )
    replay = await client.post(
        f"/api/v1/reservations/{reservation_id}/handover",
        json=handover_body,
    )

    assert first.status_code == replay.status_code == 200
    assert first.json()["reservation"]["id"] == replay.json()["reservation"]["id"]
    assert first.json()["reservation"]["status"] == replay.json()["reservation"]["status"]
    assert first.json()["case"] == replay.json()["case"]
    history_response = await client.get(f"/api/v1/cases/{case_id}/history")
    assert history_response.status_code == 200
    assert history_response.json()["total"] == 2
    assert all(
        entry["actor_username"] == "agent-a" and entry["created_at"]
        for entry in history_response.json()["items"]
    )
    async with session_factory() as session:
        reservation = await session.get(Reservation, UUID(reservation_id))
        item = await session.get(FoundItem, item_id)
        case = await session.get(Case, case_id)
        messages = list(
            await session.scalars(
                select(Message).where(
                    Message.case_id == case_id,
                    Message.role == "agent",
                    Message.visibility == "public",
                )
            )
        )
        history = list(
            await session.scalars(
                select(CaseHistory).where(
                    CaseHistory.case_id == case_id,
                    CaseHistory.event_type == "reservation_delivered",
                )
            )
        )
        assert reservation.status == "delivered"
        assert item.status == "delivered"
        assert case.status == "closed"
        assert len(messages) == 1
        assert len(history) == 1


async def test_handover_failure_before_commit_rolls_back_everything(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id)
    reservation_id = UUID(reserved.json()["id"])
    key = uuid4()

    def fail_before_commit(*args, **kwargs):
        raise RuntimeError("injected pre-commit failure")

    monkeypatch.setattr(reservation_service, "record_event", fail_before_commit)
    with pytest.raises(RuntimeError, match="injected pre-commit failure"):
        async with session_factory() as session:
            await reservation_service.handover(
                session,
                accounts_and_trips["agent_id"],
                reservation_id,
                key,
            )

    async with session_factory() as session:
        reservation = await session.get(Reservation, reservation_id)
        item = await session.get(FoundItem, item_id)
        case = await session.get(Case, case_id)
        messages = list(
            await session.scalars(
                select(Message).where(
                    Message.case_id == case_id,
                    Message.content == "وسیلهٔ جامانده برای شما تحویل شد.",
                )
            )
        )
        handovers = list(
            await session.scalars(
                select(CaseHistory).where(
                    CaseHistory.case_id == case_id,
                    CaseHistory.event_type == "reservation_delivered",
                )
            )
        )
        assert reservation.status == "active"
        assert item.status == "reserved"
        assert case.status == "in_progress"
        assert messages == []
        assert handovers == []


async def test_committed_handover_recovers_after_lost_response_and_reconnect(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    if session_factory.kw["bind"].dialect.name != "postgresql":
        pytest.skip("Reconnect recovery requires persistent PostgreSQL storage")
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id)
    reservation_id = UUID(reserved.json()["id"])
    key = uuid4()

    # Model a response lost after the service commits: commit directly, then
    # retry the same HTTP operation using the original idempotency key.
    async with session_factory() as session:
        committed = await reservation_service.handover(
            session,
            accounts_and_trips["agent_id"],
            reservation_id,
            key,
        )
    assert committed.case.status == "closed"

    await session_factory.kw["bind"].dispose()
    replay = await client.post(
        f"/api/v1/reservations/{reservation_id}/handover",
        json={"idempotency_key": str(key)},
    )
    assert replay.status_code == 200, replay.text
    assert replay.json()["reservation"]["status"] == "delivered"
    assert replay.json()["case"]["status"] == "closed"

    async with session_factory() as session:
        reservation = await session.get(Reservation, reservation_id)
        item = await session.get(FoundItem, item_id)
        case = await session.get(Case, case_id)
        handovers = list(
            await session.scalars(
                select(CaseHistory).where(
                    CaseHistory.case_id == case_id,
                    CaseHistory.event_type == "reservation_delivered",
                )
            )
        )
        confirmations = list(
            await session.scalars(
                select(Message).where(
                    Message.case_id == case_id,
                    Message.content == "وسیلهٔ جامانده برای شما تحویل شد.",
                )
            )
        )
        assert reservation.status == "delivered"
        assert item.status == "delivered"
        assert case.status == "closed"
        assert len(handovers) == 1
        assert handovers[0].actor_id == accounts_and_trips["agent_id"]
        assert handovers[0].created_at is not None
        assert len(confirmations) == 1


async def test_close_without_handover_cancels_active_reservation(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id)

    closed = await client.patch(
        f"/api/v1/cases/{case_id}/status",
        json={
            "status": "closed",
            "reason": "No matching item was confirmed",
            "idempotency_key": str(uuid4()),
        },
    )

    assert reserved.status_code == 201
    assert closed.status_code == 200
    async with session_factory() as session:
        reservation = await session.get(Reservation, UUID(reserved.json()["id"]))
        item = await session.get(FoundItem, item_id)
        case = await session.get(Case, case_id)
        events = list(
            await session.scalars(
                select(CaseHistory).where(CaseHistory.case_id == case_id)
            )
        )
        assert reservation.status == "cancelled"
        assert reservation.cancelled_reason == "No matching item was confirmed"
        assert item.status == "free"
        assert case.status == "closed"
        assert {event.event_type for event in events} == {
            "reservation_created",
            "reservation_cancelled_on_case_close",
            "case_closed_without_handover",
        }
        assert all(event.actor_id is not None for event in events)
        assert all(event.created_at is not None for event in events)


async def test_only_assigned_agent_can_reserve(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    async with session_factory.begin() as session:
        other_agent = User(
            username="agent-b",
            password_hash=hash_password("agent-b-password"),
            role="agent",
        )
        session.add(other_agent)
    await login_as(client, "agent-b", "agent-b-password")

    response = await reserve_item(client, case_id, item_id)

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "CASE_NOT_FOUND"


async def test_handover_requires_active_reservation(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id)
    reservation_id = reserved.json()["id"]

    cancelled = await client.post(
        f"/api/v1/reservations/{reservation_id}/cancel",
        json={"reason": "No longer needed", "idempotency_key": str(uuid4())},
    )
    assert cancelled.status_code == 200

    handover = await client.post(
        f"/api/v1/reservations/{reservation_id}/handover",
        json={"idempotency_key": str(uuid4())},
    )
    assert handover.status_code == 409
    assert handover.json()["error"]["code"] == "RESERVATION_NOT_ACTIVE"


async def test_cancel_requires_reason(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id)
    reservation_id = reserved.json()["id"]

    response = await client.post(
        f"/api/v1/reservations/{reservation_id}/cancel",
        json={"reason": "   ", "idempotency_key": str(uuid4())},
    )
    assert response.status_code == 422


async def test_delivered_item_cannot_be_reserved_again(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    first_case, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    second_case, _ = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_b_id"],
        accounts_and_trips["passenger_b_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, first_case, item_id)
    reservation_id = reserved.json()["id"]
    handover = await client.post(
        f"/api/v1/reservations/{reservation_id}/handover",
        json={"idempotency_key": str(uuid4())},
    )
    assert handover.status_code == 200

    response = await reserve_item(client, second_case, item_id)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "ITEM_ALREADY_RESERVED"

    async with session_factory() as session:
        item = await session.get(FoundItem, item_id)
        assert item is not None
        assert item.status == "delivered"


async def test_unassigned_agent_cannot_hand_over_item(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    async with session_factory.begin() as session:
        other_agent = User(
            username="agent-handover-other",
            password_hash=hash_password("agent-handover-password"),
            role="agent",
        )
        session.add(other_agent)
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id)
    reservation_id = reserved.json()["id"]

    await login_as(client, "agent-handover-other", "agent-handover-password")
    response = await client.post(
        f"/api/v1/reservations/{reservation_id}/handover",
        json={"idempotency_key": str(uuid4())},
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "CASE_NOT_FOUND"


async def test_replayed_handover_does_not_create_second_record(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id)
    reservation_id = reserved.json()["id"]
    key = uuid4()

    first = await client.post(
        f"/api/v1/reservations/{reservation_id}/handover",
        json={"idempotency_key": str(key)},
    )
    second = await client.post(
        f"/api/v1/reservations/{reservation_id}/handover",
        json={"idempotency_key": str(key)},
    )
    different_key = await client.post(
        f"/api/v1/reservations/{reservation_id}/handover",
        json={"idempotency_key": str(uuid4())},
    )

    assert first.status_code == second.status_code == 200
    assert first.json()["reservation"]["id"] == second.json()["reservation"]["id"]
    assert different_key.status_code == 409
    assert different_key.json()["error"]["code"] == "CASE_NOT_ACTIVE"
    async with session_factory() as session:
        history = list(
            await session.scalars(
                select(CaseHistory).where(
                    CaseHistory.case_id == case_id,
                    CaseHistory.event_type == "reservation_delivered",
                )
            )
        )
        assert len(history) == 1


async def test_reservation_history_records_agent_name_and_timestamp(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id)
    reservation_id = reserved.json()["id"]

    history_after_reserve = await client.get(f"/api/v1/cases/{case_id}/history")
    assert history_after_reserve.status_code == 200
    reserve_entries = history_after_reserve.json()["items"]
    assert any(entry["event_type"] == "reservation_created" for entry in reserve_entries)
    created_entry = next(
        entry for entry in reserve_entries if entry["event_type"] == "reservation_created"
    )
    assert created_entry["actor_username"] == "agent-a"
    assert created_entry["created_at"] is not None

    cancelled = await client.post(
        f"/api/v1/reservations/{reservation_id}/cancel",
        json={"reason": "No longer needed", "idempotency_key": str(uuid4())},
    )
    assert cancelled.status_code == 200

    history_after_cancel = await client.get(f"/api/v1/cases/{case_id}/history")
    assert history_after_cancel.status_code == 200
    cancel_entries = history_after_cancel.json()["items"]
    assert any(entry["event_type"] == "reservation_cancelled" for entry in cancel_entries)
    cancelled_entry = next(
        entry for entry in cancel_entries if entry["event_type"] == "reservation_cancelled"
    )
    assert cancelled_entry["actor_username"] == "agent-a"
    assert cancelled_entry["created_at"] is not None
    assert cancelled_entry["reservation_id"] == reservation_id


async def test_delivered_case_cannot_be_closed_again(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id)
    reservation_id = reserved.json()["id"]
    handover = await client.post(
        f"/api/v1/reservations/{reservation_id}/handover",
        json={"idempotency_key": str(uuid4())},
    )
    assert handover.status_code == 200

    closed_again = await client.patch(
        f"/api/v1/cases/{case_id}/status",
        json={
            "status": "closed",
            "reason": "Trying to close again",
            "idempotency_key": str(uuid4()),
        },
    )
    assert closed_again.status_code == 409
    assert closed_again.json()["error"]["code"] == "CASE_NOT_ACTIVE"

    async with session_factory() as session:
        item = await session.get(FoundItem, item_id)
        reservation = await session.get(Reservation, UUID(reservation_id))
        case = await session.get(Case, case_id)
        delivered_history = list(
            await session.scalars(
                select(CaseHistory).where(
                    CaseHistory.case_id == case_id,
                    CaseHistory.event_type == "reservation_cancelled_on_case_close",
                )
            )
        )
        assert item is not None and item.status == "delivered"
        assert reservation is not None and reservation.status == "delivered"
        assert case is not None and case.status == "closed"
        assert delivered_history == []


async def test_passenger_sees_reservation_result_without_agent_reason(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserve_reason = "Secret reservation reason"
    cancel_reason = "Secret cancellation reason"
    reserved = await client.post(
        "/api/v1/reservations",
        json={
            "case_id": str(case_id),
            "found_item_id": str(item_id),
            "reason": reserve_reason,
            "idempotency_key": str(uuid4()),
        },
    )
    assert reserved.status_code == 201
    reservation_id = reserved.json()["id"]
    cancelled = await client.post(
        f"/api/v1/reservations/{reservation_id}/cancel",
        json={"reason": cancel_reason, "idempotency_key": str(uuid4())},
    )
    assert cancelled.status_code == 200
    await login_as(client, "passenger-a", "passenger-a-password")
    response = await client.get(f"/api/v1/cases/{case_id}/messages")
    assert response.status_code == 200
    items = response.json()["items"]
    system_messages = [item for item in items if item["role"] == "system"]
    assert [item["content"] for item in system_messages] == [
        "رزرو وسیلهٔ جامانده لغو شد.",
        "وسیلهٔ جامانده برای پروندهٔ شما رزرو شد.",
    ]
    assert reserve_reason not in response.text
    assert cancel_reason not in response.text


async def test_case_detail_prefers_new_active_reservation_after_cancel(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    first = await reserve_item(client, case_id, item_id, uuid4())
    assert first.status_code == 201
    cancelled = await client.post(
        f"/api/v1/reservations/{first.json()['id']}/cancel",
        json={"reason": "Wrong item", "idempotency_key": str(uuid4())},
    )
    assert cancelled.status_code == 200
    second = await reserve_item(client, case_id, item_id, uuid4())
    assert second.status_code == 201
    detail = await client.get(f"/api/v1/cases/{case_id}")
    assert detail.status_code == 200
    reservation = detail.json()["reservation"]
    assert reservation["id"] == second.json()["id"]
    assert reservation["status"] == "active"


async def test_close_without_handover_notifies_passenger_reservation_cancelled(
    client: AsyncClient,
    session_factory,
    accounts_and_trips: dict[str, UUID],
) -> None:
    case_id, item_id = await make_case_and_item(
        session_factory,
        accounts_and_trips["agent_id"],
        accounts_and_trips["passenger_a_id"],
        accounts_and_trips["passenger_a_shared_trip_id"],
    )
    await login_as(client, "agent-a", "agent-a-password")
    reserved = await reserve_item(client, case_id, item_id, uuid4())
    assert reserved.status_code == 201
    reason = "Secret close reason"
    closed = await client.patch(
        f"/api/v1/cases/{case_id}/status",
        json={
            "status": "closed",
            "reason": reason,
            "idempotency_key": str(uuid4()),
        },
    )
    assert closed.status_code == 200

    await login_as(client, "passenger-a", "passenger-a-password")
    response = await client.get(f"/api/v1/cases/{case_id}/messages")
    assert response.status_code == 200
    system_messages = {
        item["content"] for item in response.json()["items"] if item["role"] == "system"
    }
    assert system_messages == {
        "وسیلهٔ جامانده برای پروندهٔ شما رزرو شد.",
        "رزرو وسیلهٔ جامانده لغو شد.",
    }
    assert reason not in response.text
