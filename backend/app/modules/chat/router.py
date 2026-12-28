from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.core.error_schemas import ErrorResponse
from app.core.pagination import PaginatedResponse, PaginationParams, paginate
from app.database.session import SessionLocal
from app.models.chat_attempt import ChatAttempt
from app.models.message import Message

from .attempts import ai_owned, expire, prepare
from .auth import passenger_id
from .response import ChatResponse
from .schemas import ChatStreamRequest, MessageReference, PublicMessage
from .service import owned_case

router = APIRouter(
    prefix="/cases/{case_id}",
    tags=["Passenger chat"],
    responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422, 503)},
)


@router.get("/messages", response_model=PaginatedResponse[PublicMessage])
async def messages(
    case_id: UUID, passenger: UUID = Depends(passenger_id), params: PaginationParams = Depends()
):
    async with SessionLocal() as session:
        case = await owned_case(session, case_id, passenger, lock=False)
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


@router.post("/chat/stream", response_class=ChatResponse, status_code=200)
async def start(case_id: UUID, data: ChatStreamRequest, passenger: UUID = Depends(passenger_id)):
    return ChatResponse(await prepare(case_id, passenger, data))


@router.post("/chat/retry", response_class=ChatResponse, status_code=200)
async def retry(case_id: UUID, data: MessageReference, passenger: UUID = Depends(passenger_id)):
    """Pass the interrupted assistant message_id, never the question text."""
    return ChatResponse(await prepare(case_id, passenger, data))
