"""Case-scoped reads and persistence mapping. The service owns transactions."""

import json
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.context import build_case_context
from app.ai.schemas import ConversationContext, SummaryResult
from app.core.exceptions import AppException
from app.models import CaseSummary, Message

from .schemas import DraftUpdate, SummaryResponse


async def source(
    session: AsyncSession, case_id: UUID
) -> tuple[tuple[UUID, ...], ConversationContext]:
    query = (
        select(
            Message.id,
            Message.case_id,
            Message.role,
            Message.visibility,
            Message.stream_status,
            Message.content,
        )
        .where(
            Message.case_id == case_id,
            Message.visibility == "public",
            Message.role.in_(("passenger", "agent", "assistant")),
            Message.stream_status == "completed",
        )
        .order_by(Message.created_at, Message.id)
        .with_for_update(read=True)
    )
    rows = (await session.execute(query)).mappings().all()
    # Keep ordered row identities local. Only the five trusted fields reach the converter.
    projections = ({key: value for key, value in row.items() if key != "id"} for row in rows)
    return tuple(row["id"] for row in rows), build_case_context(
        projections, expected_case_id=case_id
    )


async def ensure_absent(session: AsyncSession, case_id: UUID) -> None:
    if await session.scalar(select(CaseSummary.id).where(CaseSummary.case_id == case_id).limit(1)):
        raise AppException(409, "SUMMARY_ALREADY_EXISTS", "A summary already exists")


def serialize(result: SummaryResult) -> str:
    fields = result.model_dump(include={"item_specifications", "missing_information"})
    return json.dumps(fields, ensure_ascii=False)


def _content_fields(pairs: list[tuple[str, object]]) -> dict[str, object]:
    data = dict(pairs)
    if len(pairs) != 2 or set(data) != {"item_specifications", "missing_information"}:
        raise ValueError("Invalid stored summary fields")
    return data


def deserialize(row: CaseSummary) -> SummaryResponse:
    try:
        data = json.loads(row.content, object_pairs_hook=_content_fields)
        if isinstance(data, dict):
            return SummaryResponse(
                **data,
                suggested_question=row.suggested_question,
                id=row.id,
                case_id=row.case_id,
                source_message_count=row.source_message_count,
                version=row.version,
                status=row.status,
                created_at=row.created_at,
                updated_at=row.updated_at,
                reviewed_at=row.reviewed_at,
            )
    except (ValueError, RecursionError, TypeError):
        pass
    raise AppException(409, "SUMMARY_INCOMPATIBLE", "Stored summary cannot be read")


async def current(session: AsyncSession, case_id: UUID) -> SummaryResponse:
    rows = (
        await session.scalars(
            select(CaseSummary)
            .where(CaseSummary.case_id == case_id)
            .limit(2)
            .execution_options(populate_existing=True)
        )
    ).all()
    if not rows:
        raise AppException(404, "SUMMARY_NOT_FOUND", "Summary not found")
    if len(rows) > 1:
        raise AppException(409, "SUMMARY_INCOMPATIBLE", "Cannot determine current summary")
    return deserialize(rows[0])


def version_conflict() -> AppException:
    return AppException(
        409, "SUMMARY_VERSION_CONFLICT", "The summary has been modified. Refresh and try again."
    )


async def update_draft(
    session: AsyncSession, case_id: UUID, summary_id: UUID, change: DraftUpdate
) -> SummaryResponse:
    """Compare and swap after the service locks the case and verifies access."""
    statement = (
        update(CaseSummary)
        .where(
            CaseSummary.case_id == case_id,
            CaseSummary.id == summary_id,
            CaseSummary.version == change.expected_version,
            CaseSummary.status == "draft",
        )
        .values(
            content=serialize(change),
            suggested_question=change.suggested_question,
            version=CaseSummary.version + 1,
        )
        .returning(CaseSummary)
        .execution_options(populate_existing=True, synchronize_session="fetch")
    )
    row = await session.scalar(statement)
    if row is None:
        raise version_conflict()
    return deserialize(row)
