from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.exceptions import AppException
from app.database.session import SessionLocal
from app.models.case import Case
from app.models.chat_attempt import ChatAttempt
from app.models.message import Message
from app.modules.events.service import record_event

from .schemas import ChatStreamRequest, InitialMessageRequest, MessageReference, PublicMessage
from .service import owned_case, save_passenger_message

MAX_SECONDS = 90


@dataclass
class Run:
    reply: Message
    passenger_id: UUID
    version: int
    # None means replay an existing attempt without calling the provider.
    history: list[tuple[str, str]] | None = None


def ai_owned(case: Case) -> bool:
    return case.status == "ai_handling" and case.assigned_agent_id is None


async def prepare(
    session: AsyncSession,
    case_id: UUID,
    passenger: UUID,
    request: ChatStreamRequest | InitialMessageRequest | MessageReference,
) -> Run:
    # Auth's user lookup has already started this request's transaction.
    # Release its connection and case lock before streaming, including replays.
    try:
        run = await _prepare(session, case_id, passenger, request)
        await session.commit()
        return run
    except Exception:
        await session.rollback()
        raise


async def _prepare(
    session: AsyncSession,
    case_id: UUID,
    passenger: UUID,
    request: ChatStreamRequest | InitialMessageRequest | MessageReference,
) -> Run:
    case = await owned_case(session, case_id, passenger)
    version = case.assignment_version
    created = False
    retry = isinstance(request, MessageReference)
    initial = isinstance(request, InitialMessageRequest)
    if initial:
        source = await session.scalar(
            select(Message).where(
                Message.id == request.initial_message_id,
                Message.case_id == case.id,
                Message.sender_id == passenger,
                Message.role == "passenger",
                Message.visibility == "public",
                Message.client_message_id == case.client_message_id,
                Message.client_message_id.is_not(None),
            )
        )
        if source is None:
            raise AppException(404, "QUESTION_UNAVAILABLE", "Initial message unavailable")
        question_id = source.id
    elif retry:
        source = await session.scalar(
            select(Message).where(
                Message.id == request.message_id,
                Message.case_id == case_id,
                Message.visibility == "public",
                Message.role == "assistant",
            )
        )
        previous = await session.get(ChatAttempt, source.id) if source else None
        if previous is None:
            raise AppException(404, "ATTEMPT_NOT_FOUND", "Response not found")
        question_id = previous.question_id
    else:
        source, created = await save_passenger_message(session, case, request)
        question_id = source.id
        if created:
            case.revision += 1
            case.updated_at = func.now()

    if not created:
        existing = await session.scalar(
            select(Message)
            .join(ChatAttempt, ChatAttempt.reply_id == Message.id)
            .where(ChatAttempt.source_id == source.id, Message.case_id == case_id)
        )
        if existing is not None:
            expire(existing)
            return Run(existing, passenger, version)
        if initial:
            later = await session.scalar(
                select(Message.id).where(
                    Message.case_id == case.id,
                    Message.visibility == "public",
                    Message.id != source.id,
                ).limit(1)
            )
            if later:
                raise AppException(409, "QUESTION_UNAVAILABLE", "Conversation already continued")
        elif not retry:
            raise AppException(409, "MESSAGE_ALREADY_SAVED", "Message already saved")
        else:
            expire(source)
        if retry and source.stream_status not in ("cancelled", "failed"):
            raise AppException(409, "NOT_RETRYABLE", "Only interrupted responses can be retried")

    if not ai_owned(case):
        raise AppException(409, "AI_UNAVAILABLE", "Case is not assigned to AI")

    active = await session.scalars(
        select(Message).where(
            Message.case_id == case_id,
            Message.role == "assistant",
            Message.stream_status == "streaming",
        )
    )
    for item in active:
        expire(item)
        if item.stream_status == "streaming":
            raise AppException(409, "STREAM_ACTIVE", "Another response is in progress")

    turns = list(
        await session.scalars(
            select(Message)
            .where(
                Message.case_id == case_id,
                Message.visibility == "public",
                Message.role.in_(("passenger", "agent", "assistant")),
                Message.stream_status == "completed",
            )
            .order_by(Message.created_at, Message.id)
        )
    )
    history = []
    for turn in turns:
        history.append((turn.role, turn.content))
        if turn.id == question_id:
            break
    else:
        raise AppException(409, "QUESTION_UNAVAILABLE", "Original question unavailable")
    reply = Message(
        case_id=case_id,
        role="assistant",
        visibility="public",
        content="",
        stream_status="streaming",
        created_at=func.clock_timestamp(),
    )
    session.add(reply)
    await session.flush()
    session.add(
        ChatAttempt(
            reply_id=reply.id,
            source_id=source.id,
            question_id=question_id,
            assignment_version=version,
        )
    )
    return Run(reply, passenger, version, history)


def expire(reply: Message | PublicMessage):
    # Recover abandoned attempts after a worker crash.
    if reply.stream_status == "streaming" and reply.created_at < datetime.now(
        timezone.utc
    ) - timedelta(seconds=MAX_SECONDS + 10):
        reply.stream_status = "failed"


async def recover_interrupted_streams(
    session_factory: async_sessionmaker[AsyncSession] = SessionLocal,
) -> int:
    """Mark replies orphaned by a process restart so they can be retried."""
    async with session_factory.begin() as session:
        result = await session.execute(
            update(Message)
            .where(Message.role == "assistant", Message.stream_status == "streaming")
            .values(stream_status="failed")
        )
        return result.rowcount or 0


async def current(run: Run) -> bool:
    async with SessionLocal() as session:
        case = await session.scalar(
            select(Case).where(Case.id == run.reply.case_id, Case.passenger_id == run.passenger_id)
        )
        return bool(case and ai_owned(case) and case.assignment_version == run.version)


async def finish(run: Run, status: str, content: str = "") -> str:
    """Return the persisted status after checking assignment under the case lock."""
    async with SessionLocal.begin() as session:
        case = await owned_case(session, run.reply.case_id, run.passenger_id)
        reply = await session.scalar(
            select(Message)
            .where(Message.id == run.reply.id, Message.case_id == case.id)
            .with_for_update()
        )
        if reply is None:
            return "cancelled"
        if reply.stream_status != "streaming":
            return reply.stream_status
        if not ai_owned(case) or case.assignment_version != run.version:
            status = "cancelled"
        reply.stream_status = status
        if status == "completed":
            reply.content = content
            record_event(
                session,
                case_id=case.id,
                event_type="message.created",
                payload={"message": PublicMessage.model_validate(reply).model_dump(mode="json")},
            )
        return status
