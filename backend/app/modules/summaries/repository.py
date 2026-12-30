"""Case-scoped reads and persistence mapping. The service owns transactions."""

import json
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import and_, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.context import build_case_context
from app.ai.schemas import ConversationContext, SummaryResult
from app.core.exceptions import AppException
from app.models import CaseSummary, Message

from .schemas import DraftUpdate, SummaryResponse, SummaryReview


def _eligible(case_id: UUID):
    return and_(
        Message.case_id == case_id,
        Message.visibility == "public",
        Message.role.in_(("passenger", "agent", "assistant")),
        Message.stream_status == "completed",
    )


def _source_changed(case_id: UUID):
    count = select(func.count()).select_from(Message).where(_eligible(case_id)).scalar_subquery()
    return CaseSummary.source_message_count != count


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
        .where(_eligible(case_id))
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


def deserialize(row: CaseSummary, *, changed: bool = False) -> SummaryResponse:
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
                is_stale=row.status == "stale" or changed,
                created_at=row.created_at,
                updated_at=row.updated_at,
                reviewed_at=row.reviewed_at,
            )
    except (ValueError, RecursionError, TypeError):
        pass
    raise AppException(409, "SUMMARY_INCOMPATIBLE", "Stored summary cannot be read")


async def current(session: AsyncSession, case_id: UUID) -> SummaryResponse:
    rows = (
        await session.execute(
            select(CaseSummary, _source_changed(case_id))
            .where(CaseSummary.case_id == case_id)
            .order_by(CaseSummary.version.desc())
            .limit(2)
            .execution_options(populate_existing=True)
        )
    ).all()
    if not rows:
        raise AppException(404, "SUMMARY_NOT_FOUND", "Summary not found")
    if len(rows) > 1 and rows[0][0].version == rows[1][0].version:
        raise AppException(409, "SUMMARY_INCOMPATIBLE", "Cannot determine current summary")
    row, changed = rows[0]
    return deserialize(row, changed=changed)


def version_conflict() -> AppException:
    return AppException(
        409, "SUMMARY_VERSION_CONFLICT", "The summary has been modified. Refresh and try again."
    )


def stale_conflict() -> AppException:
    return AppException(
        409,
        "SUMMARY_STALE",
        "The conversation has changed. Generate a new summary before continuing.",
    )


async def mark_stale(session: AsyncSession, snapshot: SummaryResponse) -> SummaryResponse:
    """The caller must hold the case lock and supply its current authorized snapshot."""
    if snapshot.status != "draft" or not snapshot.is_stale:
        return snapshot
    return await _mutate_draft(
        session, snapshot.case_id, snapshot.id, snapshot.version, status="stale"
    )


async def update_draft(
    session: AsyncSession, case_id: UUID, summary_id: UUID, change: DraftUpdate
) -> SummaryResponse:
    return await _mutate_draft(
        session,
        case_id,
        summary_id,
        change.expected_version,
        content=serialize(change),
        suggested_question=change.suggested_question,
    )


async def review_draft(
    session: AsyncSession, case_id: UUID, summary_id: UUID, agent_id: UUID, review: SummaryReview
) -> SummaryResponse:
    return await _mutate_draft(
        session,
        case_id,
        summary_id,
        review.expected_version,
        status=review.decision,
        reviewed_by_id=agent_id,
        reviewed_at=datetime.now(timezone.utc),
    )


async def _mutate_draft(
    session: AsyncSession, case_id: UUID, summary_id: UUID, expected_version: int, **values: object
) -> SummaryResponse:
    """Compare and swap after the service locks the case and verifies access."""
    marking = values.get("status") == "stale"
    changed = _source_changed(case_id)
    statement = (
        update(CaseSummary)
        .where(
            CaseSummary.case_id == case_id,
            CaseSummary.id == summary_id,
            CaseSummary.version == expected_version,
            CaseSummary.status == "draft",
            changed if marking else ~changed,
        )
        .values(**values, version=CaseSummary.version + 1)
        .returning(CaseSummary)
        .execution_options(populate_existing=True, synchronize_session="fetch")
    )
    row = await session.scalar(statement)
    if row is None:
        # Distinguish a newly visible message from a competing summary write.
        if not marking:
            latest = await current(session, case_id)
            if latest.id == summary_id and latest.version == expected_version and latest.is_stale:
                raise stale_conflict()
        raise version_conflict()
    return deserialize(row)
