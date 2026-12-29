import asyncio
import logging
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.database.session import SessionLocal
from app.models.realtime_event import RealtimeEvent

EVENT_TYPES = frozenset(
    {"message.created", "case.assignment_changed", "case.status_changed"}
)
VISIBILITIES = frozenset({"public", "internal"})
RELAY_LOCK_KEY = 0x52414859
logger = logging.getLogger(__name__)


def record_event(
    session: AsyncSession,
    *,
    case_id: UUID,
    event_type: str,
    payload: dict[str, Any],
    visibility: str = "public",
) -> RealtimeEvent:
    """Queue an event in the caller's transaction so it commits with the domain change."""
    if event_type not in EVENT_TYPES:
        raise ValueError(f"Unknown event type: {event_type}")
    if visibility not in VISIBILITIES:
        raise ValueError(f"Unknown event visibility: {visibility}")
    event = RealtimeEvent(
        case_id=case_id,
        event_type=event_type,
        visibility=visibility,
        payload=payload,
    )
    session.add(event)
    return event


async def publish_pending(session: AsyncSession, *, limit: int = 100) -> int:
    """Assign delivery sequences to unpublished events in insertion order."""
    if session.get_bind().dialect.name == "postgresql":
        await session.execute(
            text("SELECT pg_advisory_xact_lock(:key)"), {"key": RELAY_LOCK_KEY}
        )
    events = list(
        await session.scalars(
            select(RealtimeEvent)
            .where(RealtimeEvent.published_at.is_(None))
            .order_by(RealtimeEvent.outbox_id)
            .limit(limit)
            .with_for_update()
        )
    )
    if not events:
        return 0
    sequence = await session.scalar(select(func.max(RealtimeEvent.sequence))) or 0
    now = datetime.now(timezone.utc)
    for event in events:
        sequence += 1
        event.sequence = sequence
        event.published_at = now
    await session.flush()
    return len(events)


async def publish_pending_events(
    session_factory: async_sessionmaker[AsyncSession] = SessionLocal,
) -> int:
    async with session_factory.begin() as session:
        return await publish_pending(session)


async def relay_forever(interval: float) -> None:
    while True:
        try:
            await publish_pending_events()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Realtime event relay failed")
        await asyncio.sleep(interval)
