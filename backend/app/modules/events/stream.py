import asyncio
import json
import logging
from collections.abc import AsyncIterator
from datetime import datetime, timezone
from time import monotonic

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import settings
from app.database.session import SessionLocal
from app.models.realtime_event import RealtimeEvent

from .service import EventViewer, fetch_published_events, latest_published_sequence

KEEPALIVE_SECONDS = 10.0
BATCH_SIZE = 100
logger = logging.getLogger(__name__)


def encode_event(event: RealtimeEvent) -> bytes:
    occurred_at = event.created_at
    if occurred_at.tzinfo is None:
        occurred_at = occurred_at.replace(tzinfo=timezone.utc)
    data = {
        "event_id": str(event.event_id),
        "event_type": event.event_type,
        "case_id": str(event.case_id),
        "occurred_at": occurred_at.isoformat(),
        "sequence": event.sequence,
        **event.payload,
    }
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return f"id: {event.sequence}\nevent: {event.event_type}\ndata: {payload}\n\n".encode(
        "utf-8"
    )


async def stream_events(
    viewer: EventViewer,
    after: int | None,
    expires_at: datetime,
    session_factory: async_sessionmaker[AsyncSession] = SessionLocal,
    *,
    poll_interval: float | None = None,
) -> AsyncIterator[bytes]:
    interval = (
        settings.event_stream_poll_interval_seconds
        if poll_interval is None
        else poll_interval
    )
    async with session_factory() as session:
        cursor = (
            await latest_published_sequence(session)
            if after is None
            else after
        )
    last_write = monotonic()
    while True:
        if datetime.now(timezone.utc) >= expires_at:
            return
        async with session_factory() as session:
            try:
                events = await fetch_published_events(
                    session, viewer, cursor, limit=BATCH_SIZE
                )
            except Exception:
                logger.exception(
                    "Failed to fetch realtime events for user %s at cursor %s",
                    viewer.user_id,
                    cursor,
                )
                raise
            frames = [
                (event.sequence, encode_event(event))
                for event in events
                if event.sequence is not None
            ]
        if frames:
            for sequence, frame in frames:
                cursor = sequence
                yield frame
            last_write = monotonic()
            if len(frames) == BATCH_SIZE:
                continue
        elif monotonic() - last_write >= KEEPALIVE_SECONDS:
            yield b": keep-alive\n\n"
            last_write = monotonic()
        await asyncio.sleep(interval)
