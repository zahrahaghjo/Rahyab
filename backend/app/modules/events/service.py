import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.database.session import SessionLocal
from app.models.case import Case
from app.models.realtime_event import RealtimeEvent
from app.modules.cases.access import agent_case_visibility_filter

EVENT_TYPES = frozenset(
    {
        "case.created",
        "message.created",
        "case.assignment_changed",
        "case.status_changed",
    }
)
VISIBILITIES = frozenset({"public", "internal"})
RELAY_LOCK_KEY = 0x52414859
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class EventViewer:
    user_id: UUID
    role: str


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


async def published_bounds(session: AsyncSession) -> tuple[int | None, int | None]:
    row = (
        await session.execute(
            select(func.min(RealtimeEvent.sequence), func.max(RealtimeEvent.sequence)).where(
                RealtimeEvent.published_at.is_not(None)
            )
        )
    ).one()
    return row[0], row[1]


async def latest_published_sequence(session: AsyncSession) -> int:
    sequence = await session.scalar(
        select(func.max(RealtimeEvent.sequence)).where(
            RealtimeEvent.published_at.is_not(None)
        )
    )
    return sequence or 0


async def fetch_published_events(
    session: AsyncSession,
    viewer: EventViewer,
    after: int,
    *,
    limit: int = 100,
) -> list[RealtimeEvent]:
    query = (
        select(RealtimeEvent)
        .join(Case, RealtimeEvent.case_id == Case.id)
        .where(
            RealtimeEvent.published_at.is_not(None),
            RealtimeEvent.sequence > after,
        )
    )
    if viewer.role == "passenger":
        query = query.where(
            Case.passenger_id == viewer.user_id,
            RealtimeEvent.visibility == "public",
        )
    elif viewer.role == "agent":
        previous_agent_id = RealtimeEvent.payload[
            "previous_assigned_agent_id"
        ].as_string()
        query = query.where(
            or_(
                agent_case_visibility_filter(viewer.user_id),
                and_(
                    RealtimeEvent.event_type == "case.assignment_changed",
                    or_(
                        previous_agent_id.is_(None),
                        previous_agent_id == str(viewer.user_id),
                    ),
                ),
            )
        )
    elif viewer.role != "admin":
        return []
    return list(
        await session.scalars(query.order_by(RealtimeEvent.sequence).limit(limit))
    )


async def relay_forever(
    interval: float,
    session_factory: async_sessionmaker[AsyncSession] = SessionLocal,
) -> None:
    while True:
        try:
            await publish_pending_events(session_factory)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Realtime event relay failed")
        await asyncio.sleep(interval)
