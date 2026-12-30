"""Support-agent public replies and internal notes."""

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.exceptions import AppException
from app.models.case import Case
from app.models.message import Message
from app.models.user import User

from .schemas import InternalNoteResponse, PublicMessage, SupportMessageRequest


def _existing_conflict() -> AppException:
    return AppException(
        409,
        "CLIENT_MESSAGE_ID_CONFLICT",
        "Client message ID is already in use.",
    )


async def _assigned_case(
    session: AsyncSession, case_id: UUID, agent_id: UUID, *, lock: bool = True
) -> Case:
    query = select(Case).where(Case.id == case_id, Case.assigned_agent_id == agent_id)
    case = await session.scalar(query.with_for_update() if lock else query)
    if case is None:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    return case


async def _visible_case(session: AsyncSession, case_id: UUID) -> Case:
    case = await session.scalar(select(Case).where(Case.id == case_id))
    if case is None:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    return case


def _response(
    message: Message, agent_username: str, visibility: str
) -> PublicMessage | InternalNoteResponse:
    if visibility == "internal":
        return InternalNoteResponse(
            id=message.id,
            role=message.role,
            content=message.content,
            created_at=message.created_at,
            client_message_id=message.client_message_id,
            author_username=agent_username,
        )
    return PublicMessage.model_validate(message)


async def create_agent_message(
    session: AsyncSession,
    case_id: UUID,
    agent_id: UUID,
    agent_username: str,
    data: SupportMessageRequest,
    *,
    visibility: str,
) -> PublicMessage | InternalNoteResponse:
    await session.rollback()
    client_message_id = str(data.client_message_id)
    try:
        case = await _assigned_case(session, case_id, agent_id)
        existing = await session.scalar(
            select(Message).where(
                Message.case_id == case_id,
                Message.client_message_id == client_message_id,
            )
        )
        if existing is not None:
            if (
                existing.sender_id != agent_id
                or existing.role != "agent"
                or existing.visibility != visibility
                or existing.content != data.content
            ):
                raise _existing_conflict()
            response = _response(existing, agent_username, visibility)
            await session.rollback()
            return response

        if case.status == "closed":
            raise AppException(409, "CASE_CLOSED", "Cannot send messages to a closed case.")

        message = Message(
            case_id=case_id,
            sender_id=agent_id,
            role="agent",
            visibility=visibility,
            content=data.content,
            client_message_id=client_message_id,
            stream_status="completed",
        )
        case.revision += 1
        case.updated_at = datetime.now(timezone.utc)
        session.add(message)
        await session.flush()
        await session.commit()
        return _response(message, agent_username, visibility)
    except Exception:
        if session.in_transaction():
            await session.rollback()
        raise


async def agent_public_messages(
    session: AsyncSession,
    case_id: UUID,
    *,
    page: int,
    page_size: int,
) -> tuple[list[PublicMessage], int]:
    await _visible_case(session, case_id)
    total = (
        await session.scalar(
            select(func.count())
            .select_from(Message)
            .where(Message.case_id == case_id, Message.visibility == "public")
        )
        or 0
    )
    rows = list(
        await session.scalars(
            select(Message)
            .where(Message.case_id == case_id, Message.visibility == "public")
            .order_by(Message.created_at.desc(), Message.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    )
    return [PublicMessage.model_validate(row) for row in rows], total


async def internal_notes(
    session: AsyncSession,
    case_id: UUID,
    *,
    page: int,
    page_size: int,
) -> tuple[list[InternalNoteResponse], int]:
    await _visible_case(session, case_id)
    total = (
        await session.scalar(
            select(func.count())
            .select_from(Message)
            .where(Message.case_id == case_id, Message.visibility == "internal")
        )
        or 0
    )
    author = aliased(User)
    rows = (
        await session.execute(
            select(Message, author.username)
            .outerjoin(author, Message.sender_id == author.id)
            .where(Message.case_id == case_id, Message.visibility == "internal")
            .order_by(Message.created_at.desc(), Message.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()
    return [
        InternalNoteResponse(
            id=message.id,
            role=message.role,
            content=message.content,
            created_at=message.created_at,
            client_message_id=message.client_message_id,
            author_username=username,
        )
        for message, username in rows
    ], total
