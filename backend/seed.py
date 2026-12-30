"""Idempotent demo seed for RahYab.

Creates two passengers, two support agents, trips on a shared vehicle at
19:24 and 19:51 UTC, one different-vehicle trip for each passenger, four
independent chat cases, one additional closed case, and one found-item report.
"""

import asyncio
from datetime import datetime, timezone

from sqlalchemy import select

from app.database.session import SessionLocal, engine
from app.models import Case, FoundItem, FoundReport, Message, Trip, User, Vehicle
from app.modules.auth.security import hash_password

ACCOUNTS = [
    ("passenger-a", "passenger-a-password", "passenger"),
    ("passenger-b", "passenger-b-password", "passenger"),
    ("agent-a", "agent-a-password", "agent"),
    ("agent-b", "agent-b-password", "agent"),
]

VEHICLES = [
    ("ولوو ۷۹۰۰", "۲۲ ب ۹۱۳ ایران ۱۱"),
    ("سمند", "۲۱ ج ۷۴۱ ایران ۴۴"),
    ("دنا پلاس", "۷۸ د ۹۰۲ ایران ۱۱"),
]


def utc(*parts: int) -> datetime:
    return datetime(*parts, tzinfo=timezone.utc)


async def _user(session, username: str, password: str, role: str) -> User:
    user = await session.scalar(select(User).where(User.username == username))
    if user is None:
        user = User(
            username=username,
            password_hash=hash_password(password),
            role=role,
        )
        session.add(user)
        await session.flush()
    else:
        user.password_hash = hash_password(password)
        user.role = role
    return user


async def _vehicle(session, model: str, plate: str) -> Vehicle:
    vehicle = await session.scalar(
        select(Vehicle).where(Vehicle.plate_number == plate)
    )
    if vehicle is None:
        vehicle = Vehicle(model=model, plate_number=plate)
        session.add(vehicle)
        await session.flush()
    else:
        vehicle.model = model
    return vehicle


async def _trip(
    session,
    passenger: User,
    vehicle: Vehicle,
    driver_name: str,
    started_at: datetime,
    ended_at: datetime | None,
) -> Trip:
    trip = await session.scalar(
        select(Trip).where(
            Trip.passenger_id == passenger.id,
            Trip.vehicle_id == vehicle.id,
            Trip.started_at == started_at,
        )
    )
    if trip is None:
        trip = Trip(
            passenger_id=passenger.id,
            vehicle_id=vehicle.id,
            driver_name=driver_name,
            started_at=started_at,
            ended_at=ended_at,
        )
        session.add(trip)
        await session.flush()
    return trip


async def _case(
    session,
    *,
    passenger: User,
    trip: Trip,
    agent: User | None,
    status: str,
    item_type: str,
    description: str,
    tracking_code: str,
    client_message_id: str,
    created_at: datetime,
    messages: list[tuple[str, User | None, str, datetime]],
) -> Case:
    case = await session.scalar(
        select(Case).where(
            Case.passenger_id == passenger.id,
            Case.client_message_id == client_message_id,
        )
    )
    if case is not None:
        return case
    case = Case(
        passenger_id=passenger.id,
        trip_id=trip.id,
        assigned_agent_id=agent.id if agent else None,
        item_type=item_type,
        description=description,
        tracking_code=tracking_code,
        client_message_id=client_message_id,
        status=status,
        revision=0,
        assignment_version=1 if agent else 0,
        created_at=created_at,
        updated_at=created_at,
    )
    session.add(case)
    await session.flush()
    for role, sender, content, sent_at in messages:
        session.add(
            Message(
                case_id=case.id,
                sender_id=sender.id if sender else None,
                role=role,
                visibility="public",
                content=content,
                stream_status="completed",
                created_at=sent_at,
            )
        )
    return case


async def seed() -> None:
    async with SessionLocal() as session:
        users = {
            username: await _user(session, username, password, role)
            for username, password, role in ACCOUNTS
        }
        vehicles = [
            await _vehicle(session, model, plate) for model, plate in VEHICLES
        ]
        passenger_a = users["passenger-a"]
        passenger_b = users["passenger-b"]
        agent_a = users["agent-a"]
        agent_b = users["agent-b"]

        shared = vehicles[0]
        trip_a_shared = await _trip(
            session,
            passenger_a,
            shared,
            "مهدی رضایی",
            utc(2026, 12, 28, 19, 24),
            utc(2026, 12, 28, 20, 10),
        )
        trip_b_shared = await _trip(
            session,
            passenger_b,
            shared,
            "مهدی رضایی",
            utc(2026, 12, 28, 19, 51),
            utc(2026, 12, 28, 20, 35),
        )
        trip_a_other = await _trip(
            session,
            passenger_a,
            vehicles[1],
            "علی محمدی",
            utc(2026, 12, 29, 18, 0),
            None,
        )
        trip_b_other = await _trip(
            session,
            passenger_b,
            vehicles[2],
            "سعید کریمی",
            utc(2026, 12, 29, 18, 30),
            None,
        )

        # Four independent chats.
        await _case(
            session,
            passenger=passenger_a,
            trip=trip_a_shared,
            agent=None,
            status="waiting_agent",
            item_type="bag",
            description="کوله‌پشتی مشکی با زیپ نقره‌ای و دفترچه سبز.",
            tracking_code="RY-240001",
            client_message_id="seed-chat-1",
            created_at=utc(2026, 12, 28, 20, 0),
            messages=[
                (
                    "passenger",
                    passenger_a,
                    "کوله‌پشتی مشکی با زیپ نقره‌ای را نزدیک صندلی ۱۲ جا گذاشتم.",
                    utc(2026, 12, 28, 20, 0),
                ),
                (
                    "assistant",
                    None,
                    "آیا نشانه دیگری روی کوله‌پشتی یا داخل آن بود؟",
                    utc(2026, 12, 28, 20, 1),
                ),
                (
                    "passenger",
                    passenger_a,
                    "بله، یک دفترچه سبز داخل آن است.",
                    utc(2026, 12, 28, 20, 2),
                ),
            ],
        )
        await _case(
            session,
            passenger=passenger_b,
            trip=trip_b_shared,
            agent=None,
            status="waiting_agent",
            item_type="bag",
            description="کوله‌پشتی سرمه‌ای با بند پهن.",
            tracking_code="RY-240002",
            client_message_id="seed-chat-2",
            created_at=utc(2026, 12, 28, 20, 20),
            messages=[
                (
                    "passenger",
                    passenger_b,
                    "کوله‌پشتی سرمه‌ای‌ام را در خودرو جا گذاشتم.",
                    utc(2026, 12, 28, 20, 20),
                ),
                (
                    "assistant",
                    None,
                    "بند کوله‌پشتی چه رنگی بود؟",
                    utc(2026, 12, 28, 20, 21),
                ),
            ],
        )
        await _case(
            session,
            passenger=passenger_a,
            trip=trip_a_other,
            agent=agent_a,
            status="in_progress",
            item_type="electronics",
            description="هندزفری بی‌سیم سفید با محفظه شارژ.",
            tracking_code="RY-240003",
            client_message_id="seed-chat-3",
            created_at=utc(2026, 12, 29, 18, 10),
            messages=[
                (
                    "passenger",
                    passenger_a,
                    "هندزفری سفیدم را روی صندلی جلو جا گذاشتم.",
                    utc(2026, 12, 29, 18, 10),
                ),
                (
                    "assistant",
                    None,
                    "روی محفظه شارژ نشانه‌ای وجود داشت؟",
                    utc(2026, 12, 29, 18, 11),
                ),
                (
                    "agent",
                    agent_a,
                    "در حال بررسی گزارش راننده هستم.",
                    utc(2026, 12, 29, 18, 30),
                ),
            ],
        )
        await _case(
            session,
            passenger=passenger_b,
            trip=trip_b_other,
            agent=None,
            status="ai_handling",
            item_type="documents",
            description="پوشه مدارک آبی با کارت شناسایی.",
            tracking_code="RY-240004",
            client_message_id="seed-chat-4",
            created_at=utc(2026, 12, 29, 18, 40),
            messages=[
                (
                    "passenger",
                    passenger_b,
                    "پوشه آبی مدارکم را زیر صندلی عقب جا گذاشتم.",
                    utc(2026, 12, 29, 18, 40),
                ),
                (
                    "assistant",
                    None,
                    "داخل پوشه چه مدرک دیگری بود؟",
                    utc(2026, 12, 29, 18, 41),
                ),
            ],
        )
        # One additional closed case.
        await _case(
            session,
            passenger=passenger_a,
            trip=trip_a_shared,
            agent=agent_b,
            status="closed",
            item_type="clothing",
            description="شال‌گردن خاکستری با خط باریک آبی.",
            tracking_code="RY-240005",
            client_message_id="seed-chat-5",
            created_at=utc(2026, 12, 27, 16, 0),
            messages=[
                (
                    "passenger",
                    passenger_a,
                    "شال‌گردن خاکستری‌ام را در خودرو جا گذاشتم.",
                    utc(2026, 12, 27, 16, 0),
                ),
                (
                    "agent",
                    agent_b,
                    "پرونده پس از بررسی بسته شد.",
                    utc(2026, 12, 27, 16, 30),
                ),
            ],
        )

        # One free driver report for demo matching and reservations.
        report = await session.scalar(
            select(FoundReport).where(FoundReport.tracking_code == "F-100001")
        )
        if report is None:
            item = FoundItem(
                vehicle_id=shared.id,
                item_type="bag",
                description="کوله‌پشتی مشکی با زیپ نقره‌ای و دفترچه سبز",
                location="صندلی عقب، سمت راست",
                private_marker="برچسب کوچک قرمز زیر زیپ",
                found_at=utc(2026, 12, 28, 20, 20),
                status="free",
            )
            session.add(item)
            await session.flush()
            session.add(
                FoundReport(
                    tracking_code="F-100001",
                    found_item_id=item.id,
                    vehicle_id=shared.id,
                    item_type=item.item_type,
                    description=item.description,
                    location=item.location,
                    found_at=item.found_at,
                    status="active",
                )
            )

        await session.commit()
    print(
        "Seeded 2 passengers, 2 agents, 3 vehicles, 4 trips, 5 cases "
        "(4 chats + 1 closed case), and 1 found-item report."
    )


async def main() -> None:
    try:
        await seed()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
