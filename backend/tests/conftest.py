from collections.abc import AsyncIterator
from datetime import datetime, timezone
from uuid import UUID

import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.database.session import get_session
from app.main import app
from app.models.trip import Trip
from app.models.user import User
from app.models.vehicle import Vehicle
from app.modules.auth.security import hash_password


@pytest_asyncio.fixture
async def session_factory() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        poolclass=StaticPool,
    )
    async with engine.begin() as connection:
        for table in (User.__table__, Vehicle.__table__, Trip.__table__):
            await connection.run_sync(table.create)

    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


@pytest_asyncio.fixture
async def client(
    session_factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncClient]:
    async def override_get_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_session] = override_get_session
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app),
            base_url="http://test",
            headers={"Origin": "http://localhost:5173"},
        ) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.pop(get_session, None)


@pytest_asyncio.fixture
async def accounts_and_trips(
    session_factory: async_sessionmaker[AsyncSession],
) -> dict[str, UUID]:
    async with session_factory() as session:
        passenger_a = User(
            username="passenger-a",
            password_hash=hash_password("passenger-a-password"),
            role="passenger",
        )
        passenger_b = User(
            username="passenger-b",
            password_hash=hash_password("passenger-b-password"),
            role="passenger",
        )
        agent = User(
            username="agent-a",
            password_hash=hash_password("agent-a-password"),
            role="agent",
        )
        shared_vehicle = Vehicle(model="Sedan", plate_number="TEST-SHARED")
        other_vehicle = Vehicle(model="Hatchback", plate_number="TEST-OTHER")
        session.add_all(
            [passenger_a, passenger_b, agent, shared_vehicle, other_vehicle]
        )
        await session.flush()

        passenger_a_shared_trip = Trip(
            passenger_id=passenger_a.id,
            vehicle_id=shared_vehicle.id,
            driver_name="Driver Shared",
            started_at=datetime(2025, 1, 1, 19, 24, tzinfo=timezone.utc),
        )
        passenger_b_shared_trip = Trip(
            passenger_id=passenger_b.id,
            vehicle_id=shared_vehicle.id,
            driver_name="Driver Shared B",
            started_at=datetime(2025, 1, 1, 19, 51, tzinfo=timezone.utc),
        )
        passenger_a_other_trip = Trip(
            passenger_id=passenger_a.id,
            vehicle_id=other_vehicle.id,
            driver_name="Driver Other",
            started_at=datetime(2025, 1, 2, 18, 0, tzinfo=timezone.utc),
        )
        passenger_b_other_trip = Trip(
            passenger_id=passenger_b.id,
            vehicle_id=other_vehicle.id,
            started_at=datetime(2025, 1, 2, 18, 30, tzinfo=timezone.utc),
        )
        session.add_all(
            [
                passenger_a_shared_trip,
                passenger_b_shared_trip,
                passenger_a_other_trip,
                passenger_b_other_trip,
            ]
        )
        await session.commit()

        return {
            "passenger_a_id": passenger_a.id,
            "passenger_b_id": passenger_b.id,
            "agent_id": agent.id,
            "passenger_a_shared_trip_id": passenger_a_shared_trip.id,
            "passenger_a_other_trip_id": passenger_a_other_trip.id,
            "passenger_b_shared_trip_id": passenger_b_shared_trip.id,
            "shared_vehicle_id": shared_vehicle.id,
            "other_vehicle_id": other_vehicle.id,
        }
