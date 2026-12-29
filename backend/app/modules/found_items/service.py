import secrets
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import AppException
from app.models import Case, FoundItem, FoundReport, Vehicle
from app.modules.found_items.schemas import (
    CaseMatchResponse,
    CaseMatchesResponse,
    FoundItemCreateRequest,
    FoundItemListResponse,
    FoundItemResponse,
    FoundItemUpdateRequest,
    FoundReportListResponse,
    FoundReportResponse,
    FoundReportUpdateRequest,
    MatchReason,
)


def _code() -> str:
    return f"F-{secrets.randbelow(900_000) + 100_000}"


def _item_out(item: FoundItem) -> FoundItemResponse:
    return FoundItemResponse.model_validate(
        {**{name: getattr(item, name) for name in (
            "id", "vehicle_id", "item_type", "description", "location",
            "private_marker", "status", "found_at", "created_at",
        )}, "reports": list(item.reports)}
    )


async def create(session: AsyncSession, body: FoundItemCreateRequest):
    if body.vehicle_id and not await session.get(Vehicle, body.vehicle_id):
        raise AppException(404, "VEHICLE_NOT_FOUND", "Vehicle not found")
    item = FoundItem(
        vehicle_id=body.vehicle_id, item_type=body.item_type,
        description=body.description, location=body.location,
        private_marker=body.private_marker, found_at=body.found_at, status="free",
    )
    session.add(item)
    await session.flush()
    report = FoundReport(
        tracking_code=_code(), found_item_id=item.id, vehicle_id=body.vehicle_id,
        item_type=body.item_type, description=body.description,
        location=body.location, found_at=body.found_at, status="active",
    )
    session.add(report)
    await session.commit()
    await session.refresh(report)
    return {"found_item_id": item.id, "found_report": report}


async def list_items(
    session: AsyncSession, *, page: int, page_size: int,
    query: str | None, item_type: str | None, vehicle_id: UUID | None,
    status: str | None,
) -> FoundItemListResponse:
    stmt = select(FoundItem).options(selectinload(FoundItem.reports))
    filters = []
    if query:
        pattern = f"%{query.strip()}%"
        matching_report = select(FoundReport.id).where(
            FoundReport.found_item_id == FoundItem.id,
            FoundReport.tracking_code.ilike(pattern),
        ).exists()
        filters.append(or_(FoundItem.description.ilike(pattern), matching_report))
    if item_type:
        filters.append(FoundItem.item_type.ilike(item_type.strip()))
    if vehicle_id:
        filters.append(FoundItem.vehicle_id == vehicle_id)
    if status:
        filters.append(FoundItem.status == status)
    if filters:
        stmt = stmt.where(*filters)
    total = await session.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    rows = await session.scalars(stmt.order_by(FoundItem.found_at.desc(), FoundItem.id).offset((page - 1) * page_size).limit(page_size))
    return FoundItemListResponse(
        items=[_item_out(item) for item in rows], total=total, page=page, page_size=page_size
    )


async def get_item(session: AsyncSession, item_id: UUID) -> FoundItemResponse:
    item = await session.scalar(
        select(FoundItem).options(selectinload(FoundItem.reports)).where(FoundItem.id == item_id)
    )
    if item is None:
        raise AppException(404, "FOUND_ITEM_NOT_FOUND", "Found item not found")
    return _item_out(item)


async def list_reports(
    session: AsyncSession, *, page: int, page_size: int, query: str | None,
    item_type: str | None, vehicle_id: UUID | None, status: str | None,
) -> FoundReportListResponse:
    stmt = select(FoundReport)
    if query:
        pattern = f"%{query.strip()}%"
        stmt = stmt.where(or_(FoundReport.tracking_code.ilike(pattern), FoundReport.description.ilike(pattern)))
    if item_type:
        stmt = stmt.where(FoundReport.item_type.ilike(item_type.strip()))
    if vehicle_id:
        stmt = stmt.where(FoundReport.vehicle_id == vehicle_id)
    if status:
        stmt = stmt.where(FoundReport.status == status)
    total = await session.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    rows = await session.scalars(stmt.order_by(FoundReport.created_at.desc(), FoundReport.id).offset((page - 1) * page_size).limit(page_size))
    return FoundReportListResponse(items=list(rows), total=total, page=page, page_size=page_size)


async def update_report(
    session: AsyncSession, report_id: UUID, body: FoundReportUpdateRequest
) -> FoundReportResponse:
    report = await session.scalar(select(FoundReport).where(FoundReport.id == report_id).with_for_update())
    if report is None:
        raise AppException(404, "FOUND_REPORT_NOT_FOUND", "Found report not found")
    changes = body.model_dump(exclude_unset=True)
    if changes.get("vehicle_id") and not await session.get(Vehicle, changes["vehicle_id"]):
        raise AppException(404, "VEHICLE_NOT_FOUND", "Vehicle not found")
    for key, value in changes.items():
        setattr(report, key, value)
    await session.commit()
    await session.refresh(report)
    return FoundReportResponse.model_validate(report)


async def update(session: AsyncSession, item_id: UUID, body: FoundItemUpdateRequest) -> FoundItemResponse:
    item = await session.scalar(select(FoundItem).where(FoundItem.id == item_id).with_for_update())
    if item is None:
        raise AppException(404, "FOUND_ITEM_NOT_FOUND", "Found item not found")
    changes = body.model_dump(exclude_unset=True)
    if changes.get("vehicle_id") and not await session.get(Vehicle, changes["vehicle_id"]):
        raise AppException(404, "VEHICLE_NOT_FOUND", "Vehicle not found")
    for key, value in changes.items():
        setattr(item, key, value)
    reports = list(await session.scalars(select(FoundReport).where(FoundReport.found_item_id == item_id)))
    for report in reports:
        for key in ("vehicle_id", "item_type", "description", "location", "found_at"):
            if key in changes:
                setattr(report, key, changes[key])
    await session.commit()
    return await get_item(session, item_id)


async def matches(session: AsyncSession, case_id: UUID, agent_id: UUID) -> CaseMatchesResponse:
    case = await session.get(Case, case_id)
    if case is None or case.assigned_agent_id != agent_id:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    items = list(await session.scalars(
        select(FoundItem).options(selectinload(FoundItem.reports)).where(FoundItem.status != "delivered")
        .order_by(FoundItem.found_at.desc(), FoundItem.id)
    ))
    results = []
    case_type = case.item_type.casefold()
    case_words = {word.casefold() for word in case.description.split() if len(word) > 2}
    for item in items:
        reasons = []
        score = 0
        if item.item_type.casefold() == case_type:
            score += 60
            reasons.append(MatchReason(field="item_type", message="نوع وسیله با پرونده یکسان است"))
        overlap = case_words & {word.casefold() for word in item.description.split() if len(word) > 2}
        if overlap:
            score += min(40, 10 * len(overlap))
            reasons.append(MatchReason(field="description", message="توضیحات دارای واژه‌های مشترک است: " + ", ".join(sorted(overlap))))
        results.append(CaseMatchResponse(found_item=_item_out(item), score=score, reasons=reasons))
    results.sort(key=lambda row: (-row.score, row.found_item.id.hex))
    return CaseMatchesResponse(case_id=case_id, items=results, total=len(results))
