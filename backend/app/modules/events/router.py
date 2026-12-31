from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import StreamingResponse

from app.core.config import settings
from app.core.error_schemas import ErrorResponse
from app.core.exceptions import AppException
from app.models.user import User
from app.modules.auth.dependencies import SessionDependency, require_roles
from app.modules.auth.security import access_token_expiry

from .service import EventViewer, published_bounds
from .stream import stream_events

AllRolesDependency = Annotated[
    User, Depends(require_roles("passenger", "agent", "admin"))
]

router = APIRouter(
    prefix="/events",
    tags=["events"],
    responses={code: {"model": ErrorResponse} for code in (401, 403, 410, 422)},
)


def resolve_cursor(after: int | None, last_event_id: str | None) -> int | None:
    if after is not None:
        return after
    if last_event_id and last_event_id.isdigit():
        return int(last_event_id)
    return None


@router.get("/stream")
async def event_stream(
    request: Request,
    user: AllRolesDependency,
    session: SessionDependency,
    after: Annotated[int | None, Query(ge=0)] = None,
    last_event_id: Annotated[str | None, Header(alias="Last-Event-ID")] = None,
):
    cursor = resolve_cursor(after, last_event_id)
    if cursor is not None:
        min_sequence, max_sequence = await published_bounds(session)
        unavailable = (
            (max_sequence is None and cursor > 0)
            or (max_sequence is not None and cursor > max_sequence)
            or (
                min_sequence is not None
                and cursor < min_sequence - 1
            )
        )
        if unavailable:
            await session.rollback()
            raise AppException(
                410,
                "EVENT_CURSOR_UNAVAILABLE",
                "Event replay cursor is unavailable; resynchronize through REST endpoints",
            )

    token = request.cookies.get(settings.auth_cookie_name)
    if token is None:
        await session.rollback()
        raise AppException(401, "UNAUTHORIZED", "Authentication is required")
    expires_at = access_token_expiry(token)
    viewer = EventViewer(user_id=user.id, role=user.role)
    await session.rollback()
    return StreamingResponse(
        stream_events(viewer, cursor, expires_at),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-store", "X-Accel-Buffering": "no"},
    )
