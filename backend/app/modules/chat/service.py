from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.models.case import Case
from app.models.message import Message
from app.models.user import User
from app.modules.events.service import record_event

from .schemas import (
    ChatStreamRequest,
    InternalNoteListResponse,
    InternalNoteResponse,
    MessageCreateRequest,
    PublicMessage,
)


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


async def accessible_public_case(
    session: AsyncSession, case_id: UUID, user: User
) -> Case:
    if user.role == "passenger":
        return await owned_case(session, case_id, user.id, lock=False)
    case = await session.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    return case


async def _locked_assigned_case(
    session: AsyncSession, case_id: UUID, agent_id: UUID
) -> Case:
    case = await session.scalar(
        select(Case).where(Case.id == case_id).with_for_update()
    )
    if case is None or case.assigned_agent_id != agent_id:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    return case


async def _existing_agent_message(
    session: AsyncSession,
    *,
    case_id: UUID,
    agent_id: UUID,
    data: MessageCreateRequest,
    visibility: str,
) -> Message | None:
    message = await session.scalar(
        select(Message).where(
            Message.case_id == case_id,
            Message.client_message_id == str(data.client_message_id),
        )
    )
    if message is None:
        return None
    if (
        message.sender_id != agent_id
        or message.role != "agent"
        or message.visibility != visibility
        or message.content != data.content
    ):
        raise AppException(
            409,
            "CLIENT_MESSAGE_ID_CONFLICT",
            "Client message ID is already in use with different message data.",
        )
    return message


async def _save_agent_message(
    session: AsyncSession,
    *,
    case_id: UUID,
    agent_id: UUID,
    data: MessageCreateRequest,
    visibility: str,
) -> Message:
    await session.rollback()
    try:
        case = await _locked_assigned_case(session, case_id, agent_id)
        existing = await _existing_agent_message(
            session,
            case_id=case_id,
            agent_id=agent_id,
            data=data,
            visibility=visibility,
        )
        if existing is not None:
            return existing
        if case.status == "closed":
            raise AppException(409, "CASE_CLOSED", "Cannot add messages to a closed case")

        message = Message(
            case_id=case_id,
            sender_id=agent_id,
            role="agent",
            visibility=visibility,
            content=data.content,
            client_message_id=str(data.client_message_id),
            stream_status="completed",
            created_at=datetime.now(timezone.utc),
        )
        case.revision += 1
        case.updated_at = datetime.now(timezone.utc)
        session.add(message)
        await session.flush()
        await session.refresh(message)
        message_payload = PublicMessage.model_validate(message).model_dump(mode="json")
        if visibility == "internal":
            message_payload["visibility"] = "internal"
        record_event(
            session,
            case_id=case_id,
            event_type="message.created",
            payload={"message": message_payload},
            visibility=visibility,
        )
        await session.commit()
        return message
    except IntegrityError:
        await session.rollback()
        raise AppException(
            409,
            "CLIENT_MESSAGE_ID_CONFLICT",
            "Client message ID is already in use.",
        ) from None
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise


async def post_agent_message(
    session: AsyncSession,
    *,
    case_id: UUID,
    agent: User,
    data: MessageCreateRequest,
) -> PublicMessage:
    agent_id = agent.id
    message = await _save_agent_message(
        session,
        case_id=case_id,
        agent_id=agent_id,
        data=data,
        visibility="public",
    )
    return PublicMessage.model_validate(message)


async def add_internal_note(
    session: AsyncSession,
    *,
    case_id: UUID,
    agent: User,
    data: MessageCreateRequest,
) -> InternalNoteResponse:
    agent_id = agent.id
    agent_username = agent.username
    message = await _save_agent_message(
        session,
        case_id=case_id,
        agent_id=agent_id,
        data=data,
        visibility="internal",
    )
    return InternalNoteResponse(
        id=message.id,
        role=message.role,
        author_id=agent_id,
        author_username=agent_username,
        content=message.content,
        created_at=message.created_at,
        client_message_id=message.client_message_id,
    )


async def list_internal_notes(
    session: AsyncSession,
    *,
    case_id: UUID,
    page: int,
    page_size: int,
) -> InternalNoteListResponse:
    case = await session.scalar(select(Case.id).where(Case.id == case_id))
    if case is None:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    conditions = (
        Message.case_id == case_id,
        Message.visibility == "internal",
        Message.role == "agent",
    )
    total = await session.scalar(
        select(func.count()).select_from(Message).where(*conditions)
    )
    rows = await session.execute(
        select(Message, User.username)
        .join(User, Message.sender_id == User.id)
        .where(*conditions)
        .order_by(Message.created_at.desc(), Message.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return InternalNoteListResponse(
        items=[
            InternalNoteResponse(
                id=message.id,
                role=message.role,
                author_id=message.sender_id,
                author_username=username,
                content=message.content,
                created_at=message.created_at,
                client_message_id=message.client_message_id,
            )
            for message, username in rows.all()
        ],
        total=total or 0,
        page=page,
        page_size=page_size,
    )


async def post_passenger_followup(
    session: AsyncSession, case_id: UUID, passenger_id: UUID, data: ChatStreamRequest
) -> PublicMessage:
    case = await owned_case(session, case_id, passenger_id)
    if case.status not in ("waiting_agent", "in_progress"):
        raise AppException(409, "SUPPORT_CHAT_UNAVAILABLE", "Case is not with support")
    message, created = await save_passenger_message(session, case, data)
    if created:
        case.revision += 1
        case.updated_at = func.now()
    result = PublicMessage.model_validate(message)
    await session.commit()
    return result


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
