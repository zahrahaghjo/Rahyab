import asyncio
import json
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from contextlib import suppress
from time import monotonic

from app.core.config import settings
from app.models import Case, RealtimeEvent, Trip, User, Vehicle
from app.modules.auth.security import access_token_expiry, create_access_token
from app.modules.events.router import resolve_cursor
from app.modules.events.service import (
    EventViewer,
    fetch_published_events,
    publish_pending,
    record_event,
    relay_forever,
)
from app.modules.events.stream import stream_events

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def stream_factory(tmp_path):
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{(tmp_path / 'events.db').as_posix()}"
    )
    async with engine.begin() as connection:
        for table in (
            User.__table__,
            Vehicle.__table__,
            Trip.__table__,
            Case.__table__,
            RealtimeEvent.__table__,
        ):
            await connection.run_sync(table.create)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory.begin() as session:
        passenger_a = User(username="pa", password_hash="x", role="passenger")
        passenger_b = User(username="pb", password_hash="x", role="passenger")
        agent = User(username="ag", password_hash="x", role="agent")
        vehicle = Vehicle(model="Sedan", plate_number="EVENTS-1")
        session.add_all([passenger_a, passenger_b, agent, vehicle])
        await session.flush()
        trip_a = Trip(
            passenger_id=passenger_a.id,
            vehicle_id=vehicle.id,
            driver_name="Driver A",
            started_at=datetime(2026, 1, 1, 19, 24, tzinfo=timezone.utc),
        )
        trip_b = Trip(
            passenger_id=passenger_b.id,
            vehicle_id=vehicle.id,
            driver_name="Driver B",
            started_at=datetime(2026, 1, 1, 19, 51, tzinfo=timezone.utc),
        )
        session.add_all([trip_a, trip_b])
        await session.flush()
        accounts = {
            "passenger_a_id": passenger_a.id,
            "passenger_b_id": passenger_b.id,
            "agent_id": agent.id,
            "passenger_a_shared_trip_id": trip_a.id,
            "passenger_b_shared_trip_id": trip_b.id,
        }
    try:
        yield factory, accounts
    finally:
        await engine.dispose()


@pytest_asyncio.fixture
async def http_event_tables(session_factory, accounts_and_trips):
    async with session_factory() as session:
        connection = await session.connection()
        for table in (Case.__table__, RealtimeEvent.__table__):
            await connection.run_sync(table.create)
        await session.commit()
    return session_factory, accounts_and_trips


async def make_case(factory, passenger_id, trip_id):
    async with factory.begin() as session:
        case = Case(
            passenger_id=passenger_id,
            trip_id=trip_id,
            item_type="bag",
            description="Lost bag",
        )
        session.add(case)
        await session.flush()
        case_id = case.id
    return case_id


async def add_event(
    factory,
    case_id,
    *,
    event_type="message.created",
    visibility="public",
    payload=None,
):
    async with factory.begin() as session:
        event = record_event(
            session,
            case_id=case_id,
            event_type=event_type,
            visibility=visibility,
            payload=payload or {"message": {"id": str(uuid4())}},
        )
        await session.flush()
        event_id = event.event_id
    return event_id


async def publish(factory):
    async with factory.begin() as session:
        return await publish_pending(session)


def parse_frame(frame):
    fields = {}
    for line in frame.decode("utf-8").splitlines():
        if not line or line.startswith(":"):
            continue
        key, value = line.split(": ", 1)
        fields[key] = value
    fields["data"] = json.loads(fields["data"])
    return fields


async def collect(stream, count):
    frames = []
    try:
        async for frame in stream:
            if frame.startswith(b":"):
                continue
            frames.append(parse_frame(frame))
            if len(frames) >= count:
                break
    finally:
        await stream.aclose()
    return frames


async def test_stream_filters_events_by_role_and_case(stream_factory):
    factory, accounts = stream_factory
    case_a = await make_case(
        factory,
        accounts["passenger_a_id"],
        accounts["passenger_a_shared_trip_id"],
    )
    case_b = await make_case(
        factory,
        accounts["passenger_b_id"],
        accounts["passenger_b_shared_trip_id"],
    )
    await add_event(factory, case_a)
    await add_event(
        factory,
        case_a,
        visibility="internal",
        payload={"message": {"id": "internal", "visibility": "internal"}},
    )
    await add_event(factory, case_b)
    await add_event(
        factory,
        case_a,
        event_type="case.assignment_changed",
        payload={
            "assigned_agent": None,
            "previous_assigned_agent_id": None,
            "revision": 1,
        },
    )
    assert await publish(factory) == 4

    expires = datetime.now(timezone.utc) + timedelta(minutes=5)
    viewer_a = EventViewer(accounts["passenger_a_id"], "passenger")
    viewer_b = EventViewer(accounts["passenger_b_id"], "passenger")
    viewer_agent = EventViewer(accounts["agent_id"], "agent")

    frames_a = await collect(
        stream_events(viewer_a, 0, expires, factory, poll_interval=0.01), 2
    )
    assert [frame["id"] for frame in frames_a] == ["1", "4"]
    assert [frame["event"] for frame in frames_a] == [
        "message.created",
        "case.assignment_changed",
    ]
    assert frames_a[0]["data"]["case_id"] == str(case_a)
    assert frames_a[0]["data"]["event_type"] == "message.created"
    assert frames_a[0]["data"]["sequence"] == 1
    assert frames_a[0]["data"]["occurred_at"]
    assert frames_a[0]["data"]["event_id"]
    assert frames_a[0]["data"]["message"]["id"]
    assert frames_a[1]["data"]["revision"] == 1

    frames_b = await collect(
        stream_events(viewer_b, 0, expires, factory, poll_interval=0.01), 1
    )
    assert [frame["id"] for frame in frames_b] == ["3"]

    frames_agent = await collect(
        stream_events(viewer_agent, 0, expires, factory, poll_interval=0.01), 4
    )
    assert [frame["id"] for frame in frames_agent] == ["1", "2", "3", "4"]
    assert frames_agent[1]["data"]["message"]["visibility"] == "internal"


async def test_agent_stream_uses_shared_case_visibility_rule(stream_factory):
    factory, accounts = stream_factory
    async with factory.begin() as session:
        other_agent = User(username="other-agent", password_hash="x", role="agent")
        session.add(other_agent)
        await session.flush()
        other_agent_id = other_agent.id
        records = []
        for passenger_key, trip_key, agent_id, status in (
            ("passenger_a_id", "passenger_a_shared_trip_id", accounts["agent_id"], "in_progress"),
            ("passenger_a_id", "passenger_a_shared_trip_id", other_agent_id, "in_progress"),
            ("passenger_b_id", "passenger_b_shared_trip_id", None, "waiting_agent"),
        ):
            case = Case(
                passenger_id=accounts[passenger_key],
                trip_id=accounts[trip_key],
                item_type="bag",
                description="Visibility case",
                assigned_agent_id=agent_id,
                status=status,
            )
            session.add(case)
            records.append(case)
        await session.flush()
        own_case_id, other_case_id, waiting_case_id = [case.id for case in records]

    for case_id in (own_case_id, other_case_id, waiting_case_id):
        await add_event(factory, case_id)
    assert await publish(factory) == 3

    expires = datetime.now(timezone.utc) + timedelta(minutes=5)
    agent_frames = await collect(
        stream_events(
            EventViewer(accounts["agent_id"], "agent"), 0, expires, factory, poll_interval=0.01
        ),
        2,
    )
    assert {frame["data"]["case_id"] for frame in agent_frames} == {
        str(own_case_id),
        str(waiting_case_id),
    }
    admin_frames = await collect(
        stream_events(
            EventViewer(accounts["agent_id"], "admin"), 0, expires, factory, poll_interval=0.01
        ),
        3,
    )
    assert {frame["data"]["case_id"] for frame in admin_frames} == {
        str(own_case_id),
        str(other_case_id),
        str(waiting_case_id),
    }


async def test_assignment_events_reach_previous_and_new_agents(stream_factory):
    factory, accounts = stream_factory
    async with factory.begin() as session:
        previous_agent = User(
            username="previous-agent", password_hash="x", role="agent"
        )
        new_agent = User(username="new-agent", password_hash="x", role="agent")
        other_agent = User(
            username="unrelated-agent", password_hash="x", role="agent"
        )
        session.add_all([previous_agent, new_agent, other_agent])
        await session.flush()
        reassigned_case = Case(
            passenger_id=accounts["passenger_a_id"],
            trip_id=accounts["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Reassigned case",
            assigned_agent_id=new_agent.id,
            status="in_progress",
        )
        claimed_case = Case(
            passenger_id=accounts["passenger_a_id"],
            trip_id=accounts["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Claimed case",
            assigned_agent_id=new_agent.id,
            status="in_progress",
        )
        session.add_all([reassigned_case, claimed_case])
        await session.flush()
        other_agent_id = other_agent.id
        previous_agent_id = previous_agent.id
        new_agent_id = new_agent.id
        reassigned_case_id = reassigned_case.id
        claimed_case_id = claimed_case.id

    await add_event(
        factory,
        reassigned_case_id,
        event_type="case.assignment_changed",
        payload={
            "assigned_agent": {"id": str(new_agent_id), "username": "new-agent"},
            "previous_assigned_agent_id": str(previous_agent_id),
            "revision": 1,
        },
    )
    await add_event(
        factory,
        reassigned_case_id,
        payload={"message": {"id": "later-message"}},
    )
    await add_event(
        factory,
        claimed_case_id,
        event_type="case.assignment_changed",
        payload={
            "assigned_agent": {"id": str(new_agent_id), "username": "new-agent"},
            "previous_assigned_agent_id": None,
            "revision": 1,
        },
    )
    assert await publish(factory) == 3

    async def visible_sequences(agent_id):
        async with factory() as session:
            events = await fetch_published_events(
                session, EventViewer(agent_id, "agent"), 0
            )
        return [event.sequence for event in events]

    assert await visible_sequences(previous_agent_id) == [1, 3]
    assert await visible_sequences(new_agent_id) == [1, 2, 3]
    assert await visible_sequences(other_agent_id) == [3]


async def test_case_created_event_is_delivered_to_owner_and_support_queue(
    stream_factory,
):
    factory, accounts = stream_factory
    case_id = await make_case(
        factory,
        accounts["passenger_a_id"],
        accounts["passenger_a_shared_trip_id"],
    )
    await add_event(
        factory,
        case_id,
        event_type="case.created",
        payload={"case": {"id": str(case_id)}},
    )
    assert await publish(factory) == 1

    async def visible_sequences(viewer):
        async with factory() as session:
            events = await fetch_published_events(session, viewer, 0)
        return [event.sequence for event in events]

    assert await visible_sequences(
        EventViewer(accounts["passenger_a_id"], "passenger")
    ) == [1]
    assert await visible_sequences(
        EventViewer(accounts["passenger_b_id"], "passenger")
    ) == []
    assert await visible_sequences(
        EventViewer(accounts["agent_id"], "agent")
    ) == [1]


async def test_replay_after_cursor_and_live_delivery(stream_factory):
    factory, accounts = stream_factory
    case_a = await make_case(
        factory,
        accounts["passenger_a_id"],
        accounts["passenger_a_shared_trip_id"],
    )
    for _ in range(3):
        await add_event(factory, case_a)
    assert await publish(factory) == 3

    expires = datetime.now(timezone.utc) + timedelta(minutes=5)
    viewer = EventViewer(accounts["passenger_a_id"], "passenger")
    frames = await collect(
        stream_events(viewer, 1, expires, factory, poll_interval=0.01), 2
    )
    assert [frame["id"] for frame in frames] == ["2", "3"]

    stream = stream_events(viewer, 3, expires, factory, poll_interval=0.01)
    pending = asyncio.create_task(anext(stream))
    await asyncio.sleep(0.05)
    await add_event(factory, case_a, payload={"message": {"id": "live"}})
    await publish(factory)
    try:
        frame = parse_frame(await asyncio.wait_for(pending, timeout=2))
    finally:
        await stream.aclose()
    assert frame["id"] == "4"
    assert frame["data"]["message"]["id"] == "live"


async def test_stream_without_cursor_starts_at_latest(stream_factory):
    factory, accounts = stream_factory
    case_a = await make_case(
        factory,
        accounts["passenger_a_id"],
        accounts["passenger_a_shared_trip_id"],
    )
    await add_event(factory, case_a)
    await add_event(factory, case_a)
    assert await publish(factory) == 2

    expires = datetime.now(timezone.utc) + timedelta(minutes=5)
    viewer = EventViewer(accounts["passenger_a_id"], "passenger")
    stream = stream_events(viewer, None, expires, factory, poll_interval=0.01)
    pending = asyncio.create_task(anext(stream))
    await asyncio.sleep(0.05)
    await add_event(factory, case_a, payload={"message": {"id": "after-connect"}})
    await publish(factory)
    try:
        frame = parse_frame(await asyncio.wait_for(pending, timeout=2))
    finally:
        await stream.aclose()
    assert frame["id"] == "3"
    assert frame["data"]["message"]["id"] == "after-connect"


async def test_stream_stops_when_authentication_expires(stream_factory):
    factory, accounts = stream_factory
    case_a = await make_case(
        factory,
        accounts["passenger_a_id"],
        accounts["passenger_a_shared_trip_id"],
    )
    await add_event(factory, case_a)
    await publish(factory)
    viewer = EventViewer(accounts["passenger_a_id"], "passenger")

    already_expired = datetime.now(timezone.utc) - timedelta(seconds=1)
    frames = [
        frame
        async for frame in stream_events(
            viewer, 0, already_expired, factory, poll_interval=0.01
        )
    ]
    assert frames == []

    expires_soon = datetime.now(timezone.utc) + timedelta(milliseconds=50)

    async def drain():
        return [
            frame
            async for frame in stream_events(
                viewer, 0, expires_soon, factory, poll_interval=0.01
            )
        ]

    frames = await asyncio.wait_for(drain(), timeout=2)
    assert len(frames) == 1


async def test_delivery_latency_from_commit_to_stream_frame(stream_factory):
    factory, accounts = stream_factory
    case_a = await make_case(
        factory,
        accounts["passenger_a_id"],
        accounts["passenger_a_shared_trip_id"],
    )
    viewer = EventViewer(accounts["passenger_a_id"], "passenger")
    expires = datetime.now(timezone.utc) + timedelta(minutes=5)
    relay = asyncio.create_task(
        relay_forever(settings.event_relay_interval_seconds, factory)
    )
    stream = stream_events(viewer, 0, expires, factory)
    try:
        pending = asyncio.create_task(anext(stream))
        await asyncio.sleep(0.05)
        await add_event(factory, case_a, payload={"message": {"id": "latency"}})
        started = monotonic()
        frame = parse_frame(await asyncio.wait_for(pending, timeout=2))
        elapsed = monotonic() - started
    finally:
        relay.cancel()
        with suppress(asyncio.CancelledError):
            await relay
        await stream.aclose()
    assert frame["data"]["message"]["id"] == "latency"
    assert elapsed < 2.0


async def test_access_token_expiry_and_cursor_resolution():
    token = create_access_token(uuid4())
    assert access_token_expiry(token) > datetime.now(timezone.utc)
    assert resolve_cursor(None, "42") == 42
    assert resolve_cursor(7, "42") == 7
    assert resolve_cursor(None, "not-a-number") is None
    assert resolve_cursor(None, None) is None


async def test_event_stream_requires_login_and_valid_cursor(
    client, http_event_tables, monkeypatch
):
    factory, accounts = http_event_tables
    response = await client.get("/api/v1/events/stream")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"

    case_a = await make_case(
        factory,
        accounts["passenger_a_id"],
        accounts["passenger_a_shared_trip_id"],
    )
    await add_event(factory, case_a)
    await publish(factory)
    login = await client.post(
        "/api/v1/auth/login",
        json={"username": "passenger-a", "password": "passenger-a-password"},
    )
    assert login.status_code == 200

    response = await client.get("/api/v1/events/stream?after=99")
    assert response.status_code == 410
    assert response.json()["error"]["code"] == "EVENT_CURSOR_UNAVAILABLE"

    response = await client.get(
        "/api/v1/events/stream", headers={"Last-Event-ID": "99"}
    )
    assert response.status_code == 410
    assert response.json()["error"]["code"] == "EVENT_CURSOR_UNAVAILABLE"

    response = await client.get("/api/v1/events/stream?after=-1")
    assert response.status_code == 422

    monkeypatch.setattr(settings, "access_token_expire_seconds", -60)
    client.cookies.set(
        settings.auth_cookie_name,
        create_access_token(accounts["passenger_a_id"]),
    )
    response = await client.get("/api/v1/events/stream")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"

    assert await publish(factory) == 0
    async with factory() as session:
        events = list(await session.scalars(select(RealtimeEvent)))
        assert len(events) == 1
