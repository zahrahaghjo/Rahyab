from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.core.error_schemas import ErrorResponse
from app.core.pagination import PaginatedResponse, PaginationParams, paginate
from app.models.chat_attempt import ChatAttempt
from app.models.message import Message
from app.models.user import User
from app.modules.auth.dependencies import CurrentUser, SessionDependency, require_roles

from . import support_service
from .attempts import ai_owned, expire, prepare
from .response import ChatResponse
from .schemas import (
    ChatStreamRequest,
    InitialMessageRequest,
    InternalNoteListResponse,
    InternalNoteResponse,
    MessageReference,
    PublicMessage,
    SupportMessageRequest,
)
from .service import (
    accessible_public_case,
    add_internal_note,
    list_internal_notes,
    post_agent_message,
    post_passenger_followup,
)

PassengerDependency = Annotated[User, Depends(require_roles("passenger"))]
AgentDependency = Annotated[User, Depends(require_roles("agent"))]
SupportReaderDependency = Annotated[User, Depends(require_roles("agent", "admin"))]

router = APIRouter(
    prefix="/cases/{case_id}",
    tags=["Passenger chat"],
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422, 503)},
)


@router.get("/messages", response_model=PaginatedResponse[PublicMessage])
async def messages(
    case_id: UUID,
    user: CurrentUser,
    session: SessionDependency,
    params: PaginationParams = Depends(),
):
    case = await accessible_public_case(session, case_id, user)
    query = (
        select(Message)
        .where(Message.case_id == case_id, Message.visibility == "public")
        .order_by(Message.created_at.desc(), Message.id.desc())
    )
    page = await paginate(session, query, params)
    items = [PublicMessage.model_validate(m) for m in page.items]
    for item in items:
        expire(item)
    interrupted = [item.id for item in items if item.stream_status in ("failed", "cancelled")]
    if user.role == "passenger" and interrupted and ai_owned(case):
        eligible = set(
            await session.scalars(
                select(ChatAttempt.reply_id)
                .where(ChatAttempt.reply_id.in_(interrupted))
                .except_(
                    select(ChatAttempt.source_id).where(ChatAttempt.source_id.in_(interrupted))
                )
            )
        )
        for item in items:
            item.can_retry = item.id in eligible
    return PaginatedResponse[PublicMessage](
        items=items,
        page=page.page,
        page_size=page.page_size,
        total=page.total,
    )


@router.get(
    "/support/messages",
    response_model=PaginatedResponse[PublicMessage],
    tags=["Support chat"],
)
async def support_messages(
    case_id: UUID,
    agent: AgentDependency,
    session: SessionDependency,
    params: PaginationParams = Depends(),
):
    del agent
    items, total = await support_service.agent_public_messages(
        session, case_id, page=params.page, page_size=params.page_size
    )
    return PaginatedResponse[PublicMessage](
        items=items, total=total, page=params.page, page_size=params.page_size
    )


@router.post(
    "/messages",
    response_model=PublicMessage,
    status_code=201,
    tags=["Support chat"],
)
async def create_agent_reply(
    case_id: UUID,
    data: SupportMessageRequest,
    agent: AgentDependency,
    session: SessionDependency,
) -> PublicMessage:
    return await post_agent_message(
        session,
        case_id=case_id,
        agent=agent,
        data=data,
    )


@router.get(
    "/internal-notes",
    response_model=InternalNoteListResponse,
    tags=["Support chat"],
)
async def internal_notes(
    case_id: UUID,
    _: SupportReaderDependency,
    session: SessionDependency,
    params: PaginationParams = Depends(),
) -> InternalNoteListResponse:
    return await list_internal_notes(
        session,
        case_id=case_id,
        page=params.page,
        page_size=params.page_size,
    )


@router.post(
    "/internal-notes",
    response_model=InternalNoteResponse,
    status_code=201,
    tags=["Support chat"],
)
async def add_note(
    case_id: UUID,
    data: SupportMessageRequest,
    agent: AgentDependency,
    session: SessionDependency,
) -> InternalNoteResponse:
    return await add_internal_note(
        session,
        case_id=case_id,
        agent=agent,
        data=data,
    )


@router.post("/chat/messages", response_model=PublicMessage)
async def passenger_followup(
    case_id: UUID,
    data: ChatStreamRequest,
    passenger: PassengerDependency,
    session: SessionDependency,
) -> PublicMessage:
    return await post_passenger_followup(session, case_id, passenger.id, data)


@router.post("/chat/stream", response_class=ChatResponse, status_code=200)
async def start(
    case_id: UUID,
    data: ChatStreamRequest | InitialMessageRequest,
    passenger: PassengerDependency,
    session: SessionDependency,
):
    return ChatResponse(await prepare(session, case_id, passenger.id, data))


@router.post("/chat/retry", response_class=ChatResponse, status_code=200)
async def retry(
    case_id: UUID,
    data: MessageReference,
    passenger: PassengerDependency,
    session: SessionDependency,
):
    """Pass the interrupted assistant message_id, never the question text."""
    return ChatResponse(await prepare(session, case_id, passenger.id, data))
