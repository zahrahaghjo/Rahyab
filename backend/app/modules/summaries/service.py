"""Create the first support draft without holding database resources during AI work."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.exceptions import (
    AIContextError,
    AIInvalidResponseError,
    AIProviderError,
    AITimeoutError,
)
from app.ai.factory import open_provider
from app.ai.schemas import ConversationContext, SummaryResult
from app.ai.summarization import generate_summary
from app.core.exceptions import AppException
from app.models import Case, CaseSummary, User

from . import repository
from .schemas import SummaryResponse


@asynccontextmanager
async def _transaction(session: AsyncSession, *, write: bool = False) -> AsyncIterator[None]:
    """End Auth's read transaction or start a fresh, isolated write transaction."""
    try:
        if write:
            async with session.begin():
                yield
        else:
            try:
                with session.no_autoflush:
                    yield
            finally:
                await session.rollback()
    except SQLAlchemyError:
        # SQLAlchemy errors can carry statement parameters.
        raise AppException(503, "SUMMARY_STORAGE_ERROR", "Summary storage unavailable") from None


async def _authorize(
    session: AsyncSession, case_id: UUID, agent_id: UUID, *, final: bool = False
) -> int:
    """Provisional Cases policy. Column reads bypass any cached ORM instances."""
    case = (
        await session.execute(
            select(Case.assigned_agent_id, Case.status, Case.assignment_version)
            .where(Case.id == case_id)
            .with_for_update(read=not final)
        )
    ).one_or_none()
    if not case or case.assigned_agent_id != agent_id:
        if final:
            raise AppException(409, "SUMMARY_ACCESS_CHANGED", "Case access changed")
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    role = await session.scalar(
        select(User.role).where(User.id == agent_id).with_for_update(read=True)
    )
    if role != "agent":
        raise AppException(403, "FORBIDDEN", "Access denied")
    if case.status != "in_progress":
        raise AppException(409, "SUMMARY_CASE_STATE", "Case is not in progress")
    return case.assignment_version


async def _generate(context: ConversationContext, case_id: UUID) -> SummaryResult:
    try:
        async with open_provider(operation="summary") as provider:
            return await generate_summary(context, provider, expected_case_id=case_id)
    except AITimeoutError:
        code = "AI_TIMEOUT"
    except AIInvalidResponseError:
        code = "AI_INVALID_RESPONSE"
    except (AIProviderError, ValidationError):
        code = "AI_PROVIDER_ERROR"
    raise AppException(503, code, "Summary generation unavailable")


async def create_summary(session: AsyncSession, case_id: UUID, agent_id: UUID) -> SummaryResponse:
    try:
        async with _transaction(session):
            version = await _authorize(session, case_id, agent_id)
            await repository.ensure_absent(session, case_id)
            ids, context = await repository.source(session, case_id)

        result = await _generate(context, case_id)

        async with _transaction(session, write=True):
            current_version = await _authorize(session, case_id, agent_id, final=True)
            if version != current_version:
                raise AppException(409, "SUMMARY_ACCESS_CHANGED", "Case access changed")
            await repository.ensure_absent(session, case_id)
            if await repository.source(session, case_id) != (ids, context):
                raise AppException(409, "SUMMARY_SOURCE_CHANGED", "Conversation changed")

            draft = CaseSummary(
                case_id=case_id,
                created_by_id=agent_id,
                source_message_count=len(context.messages),
                content=repository.serialize(result),
                suggested_question=result.suggested_question,
                version=1,
                status="draft",
            )
            session.add(draft)
            await session.flush()
            return repository.deserialize(draft)
    except AIContextError:
        raise AppException(
            409, "SUMMARY_CONTEXT_UNAVAILABLE", "Cannot summarize conversation"
        ) from None


async def get_summary(session: AsyncSession, case_id: UUID, agent_id: UUID) -> SummaryResponse:
    async with _transaction(session):
        await _authorize(session, case_id, agent_id)
        return await repository.current(session, case_id)
