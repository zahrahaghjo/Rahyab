import asyncio
from datetime import datetime, timezone

from sqlalchemy import select

from app.database.session import SessionLocal, engine
from app.models.trip import Trip
from app.models.user import User
from app.models.vehicle import Vehicle
from app.modules.auth.security import hash_password

TEST_USERNAME = "test-passenger"
TEST_PASSWORD = "test-passenger-password"
TEST_VEHICLE_MODEL = "ولوو ۷۹۰۰"
TEST_VEHICLE_PLATE = "۲۲ ب ۹۱۳ ایران ۱۱"
TEST_TRIPS = [
    {
        "driver_name": "مهدی رضایی",
        "started_at": datetime(2026, 12, 28, 8, 30, tzinfo=timezone.utc),
        "ended_at": datetime(2026, 12, 28, 12, 45, tzinfo=timezone.utc),
    },
    {
        "driver_name": "علی محمدی",
        "started_at": datetime(2026, 12, 29, 7, 15, tzinfo=timezone.utc),
        "ended_at": None,
    },
]


def as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


async def seed() -> None:
    async with SessionLocal() as session:
        user = await session.scalar(
            select(User).where(User.username == TEST_USERNAME)
        )
        if user is None:
            user = User(
                username=TEST_USERNAME,
                password_hash=hash_password(TEST_PASSWORD),
                role="passenger",
            )
            session.add(user)
            await session.flush()
            user_action = "created"
        else:
            user.password_hash = hash_password(TEST_PASSWORD)
            user.role = "passenger"
            user_action = "updated"

        vehicle = await session.scalar(
            select(Vehicle).where(Vehicle.plate_number == TEST_VEHICLE_PLATE)
        )
        if vehicle is None:
            vehicle = Vehicle(
                model=TEST_VEHICLE_MODEL,
                plate_number=TEST_VEHICLE_PLATE,
            )
            session.add(vehicle)
            await session.flush()
            vehicle_action = "created"
        else:
            vehicle.model = TEST_VEHICLE_MODEL
            vehicle_action = "updated"

        existing_trips = (
            await session.scalars(
                select(Trip).where(
                    Trip.passenger_id == user.id,
                    Trip.vehicle_id == vehicle.id,
                )
            )
        ).all()
        existing_starts = {as_utc(trip.started_at) for trip in existing_trips}

        created_trips = 0
        for trip_data in TEST_TRIPS:
            if trip_data["started_at"] in existing_starts:
                continue
            session.add(
                Trip(
                    passenger_id=user.id,
                    vehicle_id=vehicle.id,
                    driver_name=trip_data["driver_name"],
                    started_at=trip_data["started_at"],
                    ended_at=trip_data["ended_at"],
                )
            )
            created_trips += 1

        await session.commit()
    print(
        f"Seeded test account '{TEST_USERNAME}' ({user_action}), "
        f"vehicle ({vehicle_action}), {created_trips} new trip(s)"
    )


async def main() -> None:
    try:
        await seed()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
