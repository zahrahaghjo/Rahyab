from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.models.case import Case
from app.models.message import Message
from app.modules.events.service import record_event

from .schemas import ChatStreamRequest, PublicMessage


async def _get_existing_message(
    session: AsyncSession,
    case_id: UUID,
    passenger_id: UUID,
    data: ChatStreamRequest,
) -> Message | None:
    query = select(Message).where(
        Message.case_id == case_id,
        Message.client_message_id == str(data.client_message_id),
    )
    message = await session.scalar(query)
    if message is None:
        return None

    if (
        message.sender_id != passenger_id
        or message.role != "passenger"
        or message.visibility != "public"
        or message.content != data.content
    ):
        raise AppException(
            status_code=409,
            code="CLIENT_MESSAGE_ID_CONFLICT",
            message="Client message ID is already in use.",
        )
    return message


async def owned_case(
    session: AsyncSession, case_id: UUID, passenger_id: UUID, *, lock: bool = True
) -> Case:
    query = select(Case).where(Case.id == case_id, Case.passenger_id == passenger_id)

    case = await session.scalar(query.with_for_update() if lock else query)

    if case is None:
        raise AppException(
            status_code=404,
            code="CASE_NOT_FOUND",
            message="Case not found",
        )

    return case


async def save_passenger_message(
    session: AsyncSession,
    case: Case,
    data: ChatStreamRequest,
) -> tuple[Message, bool]:
    """Use the passenger's case returned by owned_case in this transaction."""
    if case.status != "closed":
        message = await _insert_passenger_message(session, case.id, case.passenger_id, data)
        if message is not None:
            record_event(
                session,
                case_id=case.id,
                event_type="message.created",
                payload={"message": PublicMessage.model_validate(message).model_dump(mode="json")},
            )
            return message, True

    existing_message = await _get_existing_message(session, case.id, case.passenger_id, data)
    if existing_message is not None:
        return existing_message, False

    if case.status == "closed":
        raise AppException(
            status_code=409,
            code="CASE_CLOSED",
            message="Cannot send messages to a closed case.",
        )

    raise AppException(
        status_code=409,
        code="CLIENT_MESSAGE_ID_CONFLICT",
        message="Client message ID is already in use.",
    )


async def _insert_passenger_message(
    session: AsyncSession,
    case_id: UUID,
    passenger_id: UUID,
    data: ChatStreamRequest,
) -> Message | None:
    stmt = insert(Message).values(
        case_id=case_id,
        sender_id=passenger_id,
        role="passenger",
        visibility="public",
        content=data.content,
        client_message_id=str(data.client_message_id),
        stream_status="completed",
        created_at=func.clock_timestamp(),
    )

    stmt = stmt.on_conflict_do_nothing(
        index_elements=[
            Message.case_id,
            Message.client_message_id,
        ],
        index_where=Message.client_message_id.is_not(None),
    )

    return await session.scalar(stmt.returning(Message))
