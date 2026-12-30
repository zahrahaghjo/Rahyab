from uuid import uuid4

import pytest
import pytest_asyncio
from sqlalchemy import func, select

from app.models import Case, ChatAttempt, Message, RealtimeEvent
from app.modules.chat import attempts
from app.modules.chat import service as chat_service
from app.modules.chat.attempts import Run, finish
from app.modules.chat.schemas import ChatStreamRequest
from app.modules.events.service import publish_pending, record_event

pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def event_tables(session_factory, accounts_and_trips):
    async with session_factory() as session:
        connection = await session.connection()
        for table in (
            Case.__table__,
            Message.__table__,
            ChatAttempt.__table__,
            RealtimeEvent.__table__,
        ):
            await connection.run_sync(table.create)
        await session.commit()
    return session_factory, accounts_and_trips


async def make_case(factory, accounts_and_trips):
    async with factory.begin() as session:
        case = Case(
            passenger_id=accounts_and_trips["passenger_a_id"],
            trip_id=accounts_and_trips["passenger_a_shared_trip_id"],
            item_type="bag",
            description="Lost bag",
        )
        session.add(case)
        await session.flush()
        case_id = case.id
    return case_id


async def test_publish_assigns_stable_sequence_and_stays_idempotent(event_tables):
    factory, accounts = event_tables
    case_id = await make_case(factory, accounts)

    async with factory() as session:
        event = record_event(
            session,
            case_id=case_id,
            event_type="message.created",
            payload={"message": {"id": str(uuid4())}},
        )
        await session.commit()
        event_id = event.event_id

    async with factory() as session:
        unpublished = await session.scalar(select(RealtimeEvent))
        assert unpublished is not None
        assert unpublished.sequence is None
        assert unpublished.published_at is None
        assert unpublished.visibility == "public"
        assert await publish_pending(session) == 1
        await session.commit()

    async with factory() as session:
        published = await session.scalar(select(RealtimeEvent))
        assert published.event_id == event_id
        assert published.sequence == 1
        assert published.published_at is not None
        assert await publish_pending(session) == 0
        await session.commit()


async def test_rolled_back_event_is_never_recorded(event_tables):
    factory, accounts = event_tables
    case_id = await make_case(factory, accounts)

    async with factory() as session:
        record_event(
            session,
            case_id=case_id,
            event_type="case.status_changed",
            payload={"status": "in_progress", "revision": 1},
        )
        await session.flush()
        await session.rollback()

    async with factory.begin() as session:
        assert await publish_pending(session) == 0
        assert await session.scalar(select(func.count()).select_from(RealtimeEvent)) == 0


async def test_failed_publish_can_be_retried_without_losing_order(event_tables):
    factory, accounts = event_tables
    case_id = await make_case(factory, accounts)

    async with factory.begin() as session:
        for status in ("waiting_agent", "in_progress"):
            record_event(
                session,
                case_id=case_id,
                event_type="case.status_changed",
                payload={"status": status, "revision": 1},
            )

    async with factory() as session:
        assert await publish_pending(session) == 2
        await session.rollback()

    async with factory() as session:
        unpublished = list(await session.scalars(select(RealtimeEvent)))
        assert [event.sequence for event in unpublished] == [None, None]
        assert [event.published_at for event in unpublished] == [None, None]

    async with factory.begin() as session:
        assert await publish_pending(session) == 2

    async with factory.begin() as session:
        record_event(
            session,
            case_id=case_id,
            event_type="case.status_changed",
            payload={"status": "closed", "revision": 2},
        )
        assert await session.scalar(select(func.count()).select_from(RealtimeEvent)) == 3

    async with factory.begin() as session:
        assert await publish_pending(session) == 1

    async with factory() as session:
        events = list(
            await session.scalars(select(RealtimeEvent).order_by(RealtimeEvent.sequence))
        )
        assert [event.sequence for event in events] == [1, 2, 3]
        assert [event.payload["status"] for event in events] == [
            "waiting_agent",
            "in_progress",
            "closed",
        ]
        assert len({event.event_id for event in events}) == 3


async def test_unknown_event_type_is_rejected(event_tables):
    factory, accounts = event_tables
    case_id = await make_case(factory, accounts)
    async with factory() as session:
        with pytest.raises(ValueError):
            record_event(
                session,
                case_id=case_id,
                event_type="unknown.event",
                payload={},
            )


async def test_passenger_message_and_completed_reply_record_events(
    event_tables, monkeypatch
):
    factory, accounts = event_tables
    case_id = await make_case(factory, accounts)
    monkeypatch.setattr(attempts, "SessionLocal", factory)

    async def fake_insert(session, case_id, passenger_id, data):
        message = Message(
            case_id=case_id,
            sender_id=passenger_id,
            role="passenger",
            visibility="public",
            content=data.content,
            client_message_id=str(data.client_message_id),
            stream_status="completed",
        )
        session.add(message)
        await session.flush()
        await session.refresh(message)
        return message

    monkeypatch.setattr(chat_service, "_insert_passenger_message", fake_insert)

    async with factory.begin() as session:
        case = await session.get(Case, case_id)
        message, created = await chat_service.save_passenger_message(
            session,
            case,
            ChatStreamRequest(content="lost bag", client_message_id=uuid4()),
        )
        assert created
        reply = Message(
            case_id=case_id,
            role="assistant",
            visibility="public",
            content="",
            stream_status="streaming",
        )
        session.add(reply)
        await session.flush()
        reply_id = reply.id
        passenger_id = case.passenger_id
        source_id = message.id

    async with factory() as session:
        attempt = ChatAttempt(
            reply_id=reply_id,
            source_id=source_id,
            question_id=source_id,
            assignment_version=0,
        )
        session.add(attempt)
        reply = await session.get(Message, reply_id)
        assert reply is not None
        status = await finish(
            Run(reply, passenger_id, 0), "completed", "hello"
        )
        assert status == "completed"

    async with factory() as session:
        events = list(
            await session.scalars(select(RealtimeEvent).order_by(RealtimeEvent.outbox_id))
        )
    assert [event.event_type for event in events] == ["message.created", "message.created"]
    assert [event.visibility for event in events] == ["public", "public"]
    messages = [event.payload["message"] for event in events]
    assert [message["role"] for message in messages] == ["passenger", "assistant"]
    assert [message["content"] for message in messages] == ["lost bag", "hello"]
    assert [message["stream_status"] for message in messages] == ["completed", "completed"]
    assert len({message["id"] for message in messages}) == 2

    async with factory.begin() as session:
        assert await publish_pending(session) == 2
    async with factory() as session:
        published = list(
            await session.scalars(select(RealtimeEvent).order_by(RealtimeEvent.sequence))
        )
        assert [event.sequence for event in published] == [1, 2]
        assert len({event.event_id for event in published}) == 2


async def test_failed_assistant_reply_adds_no_completed_event(event_tables, monkeypatch):
    factory, accounts = event_tables
    case_id = await make_case(factory, accounts)
    monkeypatch.setattr(attempts, "SessionLocal", factory)

    async with factory.begin() as session:
        case = await session.get(Case, case_id)
        reply = Message(
            case_id=case_id,
            role="assistant",
            visibility="public",
            content="partial",
            stream_status="streaming",
        )
        session.add(reply)
        await session.flush()
        reply_id = reply.id
        passenger_id = case.passenger_id

    async with factory() as session:
        reply = await session.get(Message, reply_id)
        assert reply is not None
        status = await finish(Run(reply, passenger_id, 0), "failed", "")
        assert status == "failed"

    async with factory() as session:
        assert await session.scalar(select(func.count()).select_from(RealtimeEvent)) == 0
