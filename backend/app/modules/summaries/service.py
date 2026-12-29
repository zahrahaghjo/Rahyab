"""Authorize summary reads, generation and version-checked draft changes."""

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
from .schemas import DraftUpdate, MutationRequest, SummaryPatch, SummaryResponse, SummaryReview


@asynccontextmanager
async def _storage_errors() -> AsyncIterator[None]:
    try:
        yield
    except SQLAlchemyError:
        # SQLAlchemy errors can carry statement parameters.
        raise AppException(503, "SUMMARY_STORAGE_ERROR", "Summary storage unavailable") from None


@asynccontextmanager
async def _transaction(session: AsyncSession, *, write: bool = False) -> AsyncIterator[None]:
    """End Auth's read transaction or start a fresh, isolated write transaction."""
    async with _storage_errors():
        if write:
            async with session.begin():
                yield
        else:
            try:
                with session.no_autoflush:
                    yield
            finally:
                await session.rollback()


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


async def update_draft(
    session: AsyncSession,
    case_id: UUID,
    summary_id: UUID,
    agent_id: UUID,
    change: DraftUpdate,
) -> SummaryResponse:
    """Join the caller's transaction. The caller must commit or roll back promptly."""
    change = DraftUpdate.model_validate(change)
    async with _storage_errors():
        with session.no_autoflush:
            await _editable(session, case_id, agent_id, change.expected_version, summary_id)
            return await repository.update_draft(session, case_id, summary_id, change)


async def _checked_summary(
    session: AsyncSession,
    case_id: UUID,
    agent_id: UUID,
    expected_version: int,
    summary_id: UUID | None = None,
) -> SummaryResponse:
    # Shared case and user locks block reassignment and role changes until commit.
    await _authorize(session, case_id, agent_id)
    # populate_existing must never discard an unflushed local summary edit.
    if any(isinstance(row, CaseSummary) for row in session.dirty | session.new | session.deleted):
        raise repository.version_conflict()
    current = await repository.current(session, case_id)
    if summary_id is not None and current.id != summary_id:
        raise AppException(404, "SUMMARY_NOT_FOUND", "Summary not found")
    if current.version == 0:
        raise AppException(409, "SUMMARY_INCOMPATIBLE", "Legacy summary is read-only")
    if current.version != expected_version:
        raise repository.version_conflict()
    return current


async def mark_stale(
    session: AsyncSession, case_id: UUID, summary_id: UUID, agent_id: UUID, expected_version: int
) -> SummaryResponse:
    """Recheck the source under authorization. The caller owns commit and rollback."""
    expected_version = MutationRequest(expected_version=expected_version).expected_version
    async with _storage_errors():
        with session.no_autoflush:
            snapshot = await _checked_summary(
                session, case_id, agent_id, expected_version, summary_id
            )
            return await repository.mark_stale(session, snapshot)


async def _editable(
    session: AsyncSession,
    case_id: UUID,
    agent_id: UUID,
    expected_version: int,
    summary_id: UUID | None = None,
) -> SummaryResponse:
    current = await _checked_summary(session, case_id, agent_id, expected_version, summary_id)
    if current.status != "draft":
        raise AppException(409, "SUMMARY_NOT_EDITABLE", "Only drafts can be changed")
    if current.is_stale:
        raise repository.stale_conflict()
    return current


async def mutate_summary(
    session: AsyncSession, case_id: UUID, agent_id: UUID, request: SummaryPatch | SummaryReview
) -> SummaryResponse:
    """Own the dedicated HTTP session. End Auth's read before taking write locks."""
    async with _storage_errors():
        await session.rollback()
    async with _transaction(session, write=True):
        current = await _editable(session, case_id, agent_id, request.expected_version)
        if isinstance(request, SummaryReview):
            return await repository.review_draft(session, case_id, current.id, agent_id, request)

        changes = request.model_dump(exclude_unset=True, exclude={"expected_version"})
        if all(getattr(current, field) == value for field, value in changes.items()):
            return current
        fields = current.model_dump(include=set(SummaryResult.model_fields))
        change = DraftUpdate(expected_version=request.expected_version, **(fields | changes))
        return await repository.update_draft(session, case_id, current.id, change)
