import re
from datetime import datetime, timezone

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.models import Case, Message, Trip, User, Vehicle

pytestmark = pytest.mark.asyncio


async def make_session_factory():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool)
    async with engine.begin() as connection:
        for table in (
            User.__table__,
            Vehicle.__table__,
            Trip.__table__,
            Case.__table__,
            Message.__table__,
        ):
            await connection.run_sync(table.create)
    return engine, async_sessionmaker(engine, expire_on_commit=False)


async def make_owner_and_trip(session) -> tuple[User, Trip]:
    passenger = User(username="passenger", password_hash="hash", role="passenger")
    vehicle = Vehicle(model="Sedan", plate_number="TEST-1")
    session.add_all([passenger, vehicle])
    await session.flush()
    trip = Trip(
        passenger_id=passenger.id,
        vehicle_id=vehicle.id,
        started_at=datetime(2026, 1, 1, 19, 24, tzinfo=timezone.utc),
    )
    session.add(trip)
    await session.flush()
    return passenger, trip


async def test_case_tracking_code_and_revision_defaults():
    engine, factory = await make_session_factory()
    try:
        async with factory() as session:
            passenger, trip = await make_owner_and_trip(session)
            case = Case(
                passenger_id=passenger.id,
                trip_id=trip.id,
                item_type="bag",
                description="Lost bag",
            )
            session.add(case)
            await session.commit()

            assert re.fullmatch(r"RY-\d{6}", case.tracking_code)
            assert case.revision == 0
    finally:
        await engine.dispose()


async def test_case_tracking_code_is_unique_in_database():
    engine, factory = await make_session_factory()
    try:
        async with factory() as session:
            passenger, trip = await make_owner_and_trip(session)
            session.add_all(
                [
                    Case(
                        passenger_id=passenger.id,
                        trip_id=trip.id,
                        tracking_code="RY-123456",
                        item_type="bag",
                        description="Lost bag",
                    ),
                    Case(
                        passenger_id=passenger.id,
                        trip_id=trip.id,
                        tracking_code="RY-123456",
                        item_type="documents",
                        description="Lost documents",
                    ),
                ]
            )
            with pytest.raises(IntegrityError):
                await session.commit()
    finally:
        await engine.dispose()


async def test_initial_passenger_message_fields():
    engine, factory = await make_session_factory()
    try:
        async with factory() as session:
            passenger, trip = await make_owner_and_trip(session)
            case = Case(
                passenger_id=passenger.id,
                trip_id=trip.id,
                item_type="bag",
                description="Lost bag",
            )
            session.add(case)
            await session.flush()
            message = Message(
                case_id=case.id,
                sender_id=passenger.id,
                role="passenger",
                visibility="public",
                content="Lost bag",
                client_message_id="f0f0f0f0-0000-4000-8000-000000000001",
            )
            session.add(message)
            await session.commit()

            assert message.created_at is not None
            assert message.role == "passenger"
            assert message.visibility == "public"
            assert message.client_message_id == "f0f0f0f0-0000-4000-8000-000000000001"
    finally:
        await engine.dispose()
