from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.core.error_schemas import ErrorResponse
from app.core.pagination import PaginatedResponse, PaginationParams, paginate
from app.models.chat_attempt import ChatAttempt
from app.models.message import Message
from app.models.user import User
from app.modules.auth.dependencies import SessionDependency, require_roles

from . import support_service
from .attempts import ai_owned, expire, prepare
from .response import ChatResponse
from .schemas import (
    ChatStreamRequest,
    InternalNoteResponse,
    MessageReference,
    PublicMessage,
    SupportMessageRequest,
)
from .service import owned_case

PassengerDependency = Annotated[User, Depends(require_roles("passenger"))]
AgentDependency = Annotated[User, Depends(require_roles("agent"))]

router = APIRouter(
    prefix="/cases/{case_id}",
    tags=["Passenger chat"],
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422, 503)},
)


@router.get("/messages", response_model=PaginatedResponse[PublicMessage])
async def messages(
    case_id: UUID,
    passenger: PassengerDependency,
    session: SessionDependency,
    params: PaginationParams = Depends(),
):
    case = await owned_case(session, case_id, passenger.id, lock=False)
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
    if interrupted and ai_owned(case):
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
    return await support_service.create_agent_message(
        session,
        case_id,
        agent.id,
        agent.username,
        data,
        visibility="public",
    )


@router.get(
    "/internal-notes",
    response_model=PaginatedResponse[InternalNoteResponse],
    tags=["Support chat"],
)
async def list_internal_notes(
    case_id: UUID,
    agent: AgentDependency,
    session: SessionDependency,
    params: PaginationParams = Depends(),
):
    del agent
    items, total = await support_service.internal_notes(
        session, case_id, page=params.page, page_size=params.page_size
    )
    return PaginatedResponse[InternalNoteResponse](
        items=items, total=total, page=params.page, page_size=params.page_size
    )


@router.post(
    "/internal-notes",
    response_model=InternalNoteResponse,
    status_code=201,
    tags=["Support chat"],
)
async def create_internal_note(
    case_id: UUID,
    data: SupportMessageRequest,
    agent: AgentDependency,
    session: SessionDependency,
) -> InternalNoteResponse:
    return await support_service.create_agent_message(
        session,
        case_id,
        agent.id,
        agent.username,
        data,
        visibility="internal",
    )


@router.post("/chat/stream", response_class=ChatResponse, status_code=200)
async def start(
    case_id: UUID,
    data: ChatStreamRequest,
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
