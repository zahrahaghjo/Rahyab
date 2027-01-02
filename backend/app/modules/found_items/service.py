import secrets
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import AppException
from app.models import Case, FoundItem, FoundReport, Reservation, User, Vehicle
from app.modules.cases.service import case_title
from app.modules.found_items.schemas import (
    CaseMatchResponse,
    CaseMatchesResponse,
    ReportCaseMatch,
    ReportMatchesResponse,
    FoundItemCreateRequest,
    FoundItemListResponse,
    FoundItemResponse,
    FoundItemUpdateRequest,
    FoundReportListResponse,
    FoundReportResponse,
    FoundReportUpdateRequest,
    MatchReason,
    MergeReportsRequest,
    MergeReportsResponse,
    DuplicateCandidate,
    DuplicateCandidatesResponse,
)


def _code() -> str:
    return f"F-{secrets.randbelow(900_000) + 100_000}"


async def _canonical_item(session: AsyncSession, item: FoundItem) -> FoundItem:
    seen = {item.id}
    while item.merged_into_item_id is not None:
        next_id = item.merged_into_item_id
        if next_id in seen:
            raise AppException(409, "ITEM_MERGE_CYCLE", "Invalid canonical item chain")
        seen.add(next_id)
        next_item = await session.get(FoundItem, next_id)
        if next_item is None:
            raise AppException(409, "CANONICAL_ITEM_MISSING", "Canonical item is unavailable")
        item = next_item
    return item


def _item_out(item: FoundItem) -> FoundItemResponse:
    return FoundItemResponse.model_validate(
        {**{name: getattr(item, name) for name in (
            "id", "vehicle_id", "item_type", "description", "location",
            "private_marker", "status", "found_at", "created_at",
        )}, "reports": [
            {**report.__dict__, "item_status": item.status} for report in item.reports
        ]}
    )


async def create(session: AsyncSession, body: FoundItemCreateRequest):
    if not await session.get(Vehicle, body.vehicle_id):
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
    return {"found_item_id": item.id, "found_report": {**report.__dict__, "item_status": item.status}}


async def list_vehicles(session: AsyncSession):
    rows = await session.scalars(
        select(Vehicle).order_by(Vehicle.model, Vehicle.plate_number, Vehicle.id)
    )
    return [
        {"id": vehicle.id, "model": vehicle.model, "plate_number": vehicle.plate_number}
        for vehicle in rows
    ]


async def list_items(
    session: AsyncSession, *, page: int, page_size: int,
    query: str | None, item_type: str | None, vehicle_id: UUID | None,
    status: str | None,
) -> FoundItemListResponse:
    stmt = select(FoundItem).options(selectinload(FoundItem.reports)).where(FoundItem.merged_into_item_id.is_(None))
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
    item = await _canonical_item(session, item)
    item = await session.scalar(
        select(FoundItem).options(selectinload(FoundItem.reports)).where(FoundItem.id == item.id)
    )
    return _item_out(item)


async def list_reports(
    session: AsyncSession, *, page: int, page_size: int, query: str | None,
    item_type: str | None, vehicle_id: UUID | None, status: str | None,
) -> FoundReportListResponse:
    stmt = select(FoundReport, FoundItem.status).join(FoundItem, FoundReport.found_item_id == FoundItem.id)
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
    rows = (await session.execute(stmt.order_by(FoundReport.created_at.desc(), FoundReport.id).offset((page - 1) * page_size).limit(page_size))).all()
    return FoundReportListResponse(
        items=[FoundReportResponse.model_validate({**report.__dict__, "item_status": item_status}) for report, item_status in rows],
        total=total, page=page, page_size=page_size,
    )


async def update_report(
    session: AsyncSession, report_id: UUID, body: FoundReportUpdateRequest
) -> FoundReportResponse:
    report = await session.scalar(select(FoundReport).where(FoundReport.id == report_id).with_for_update())
    if report is None:
        raise AppException(404, "FOUND_REPORT_NOT_FOUND", "Found report not found")
    changes = body.model_dump(exclude_unset=True)
    if "vehicle_id" in changes and not await session.get(Vehicle, changes["vehicle_id"]):
        raise AppException(404, "VEHICLE_NOT_FOUND", "Vehicle not found")
    for key, value in changes.items():
        setattr(report, key, value)
    if changes and report.status == "active":
        item = await session.scalar(
            select(FoundItem).where(FoundItem.id == report.found_item_id).with_for_update()
        )
        if item is not None:
            for key, value in changes.items():
                setattr(item, key, value)
    await session.commit()
    await session.refresh(report)
    item_status = await session.scalar(select(FoundItem.status).where(FoundItem.id == report.found_item_id))
    return FoundReportResponse.model_validate({**report.__dict__, "item_status": item_status})


async def merge_reports(
    session: AsyncSession, agent_id: UUID, body: MergeReportsRequest
) -> MergeReportsResponse:
    if body.source_tracking_code == body.target_tracking_code:
        raise AppException(422, "SAME_REPORT", "Choose two different reports")
    source = await session.scalar(select(FoundReport).where(FoundReport.tracking_code == body.source_tracking_code).with_for_update())
    target = await session.scalar(select(FoundReport).where(FoundReport.tracking_code == body.target_tracking_code).with_for_update())
    if source is None or target is None:
        raise AppException(404, "FOUND_REPORT_NOT_FOUND", "Found report not found")
    if source.status == "merged":
        if source.merged_into_id != target.id or source.merge_reason != body.reason:
            raise AppException(409, "REPORT_ALREADY_MERGED", "Source report is already merged")
        canonical = await session.get(FoundItem, target.found_item_id)
        codes = list(await session.scalars(select(FoundReport.tracking_code).where(FoundReport.found_item_id == canonical.id).order_by(FoundReport.tracking_code)))
        return MergeReportsResponse(canonical_found_item_id=canonical.id, canonical_tracking_code=target.tracking_code, tracking_codes=codes, item_status=canonical.status, merged=False)
    if target.status != "active":
        raise AppException(409, "TARGET_REPORT_MERGED", "Target report must be active")
    item_ids = sorted({source.found_item_id, target.found_item_id}, key=str)
    items = list(await session.scalars(select(FoundItem).where(FoundItem.id.in_(item_ids)).order_by(FoundItem.id).with_for_update()))
    by_id = {item.id: item for item in items}
    source_item, target_item = by_id[source.found_item_id], by_id[target.found_item_id]
    if source_item.status == "delivered" or target_item.status == "delivered":
        raise AppException(409, "DELIVERED_ITEM_MERGE", "Delivered items cannot be merged")
    active = list(await session.scalars(select(Reservation).where(Reservation.found_item_id.in_(item_ids), Reservation.status == "active").with_for_update()))
    if len(active) > 1:
        raise AppException(409, "ACTIVE_RESERVATION_CONFLICT", "Both reports have active reservations")
    if active:
        active[0].found_item_id = target_item.id
        target_item.status = "reserved"
        source_item.status = "reserved"
    else:
        source_item.status = target_item.status
    source_item.merged_into_item_id = target_item.id
    await session.flush()
    await session.execute(
        FoundReport.__table__.update().where(
            FoundReport.found_item_id == source_item.id, FoundReport.id != source.id
        ).values(found_item_id=target_item.id)
    )
    source.found_item_id = target_item.id
    source.status = "merged"
    source.merged_into_id = target.id
    source.merged_at = datetime.now(timezone.utc)
    source.merged_by_agent_id = agent_id
    source.merge_reason = body.reason
    await session.commit()
    codes = list(await session.scalars(select(FoundReport.tracking_code).where(FoundReport.found_item_id == target_item.id).order_by(FoundReport.tracking_code)))
    return MergeReportsResponse(canonical_found_item_id=target_item.id, canonical_tracking_code=target.tracking_code, tracking_codes=codes, item_status=target_item.status, merged=True)


async def duplicate_candidates(session: AsyncSession, report_id: UUID) -> DuplicateCandidatesResponse:
    source = await session.get(FoundReport, report_id)
    if source is None:
        raise AppException(404, "FOUND_REPORT_NOT_FOUND", "Found report not found")
    source_status = await session.scalar(select(FoundItem.status).where(FoundItem.id == source.found_item_id))
    source_data = FoundReportResponse.model_validate({**source.__dict__, "item_status": source_status})
    reports = list(await session.scalars(select(FoundReport).where(FoundReport.id != report_id, FoundReport.status == "active").order_by(FoundReport.tracking_code)))
    source_words = {word.casefold() for word in source.description.split() if len(word) > 2}
    candidates = []
    for report in reports:
        overlap = source_words & {word.casefold() for word in report.description.split() if len(word) > 2}
        score = (60 if report.item_type.casefold() == source.item_type.casefold() else 0) + min(40, 10 * len(overlap))
        if not score:
            continue
        reasons = []
        if report.item_type.casefold() == source.item_type.casefold():
            reasons.append(MatchReason(field="item_type", message="نوع وسیله یکسان است"))
        if overlap:
            reasons.append(MatchReason(field="description", message="واژه‌های مشترک: " + ", ".join(sorted(overlap))))
        status = await session.scalar(select(FoundItem.status).where(FoundItem.id == report.found_item_id))
        candidates.append(DuplicateCandidate(report=FoundReportResponse.model_validate({**report.__dict__, "item_status": status}), score=score, reasons=reasons))
    candidates.sort(key=lambda row: (-row.score, row.report.tracking_code))
    return DuplicateCandidatesResponse(source_report=source_data, candidates=candidates)


async def update(session: AsyncSession, item_id: UUID, body: FoundItemUpdateRequest) -> FoundItemResponse:
    item = await session.scalar(select(FoundItem).where(FoundItem.id == item_id).with_for_update())
    if item is None:
        raise AppException(404, "FOUND_ITEM_NOT_FOUND", "Found item not found")
    changes = body.model_dump(exclude_unset=True)
    if "vehicle_id" in changes and not await session.get(Vehicle, changes["vehicle_id"]):
        raise AppException(404, "VEHICLE_NOT_FOUND", "Vehicle not found")
    for key, value in changes.items():
        setattr(item, key, value)
    reports = list(
        await session.scalars(
            select(FoundReport).where(
                FoundReport.found_item_id == item_id,
                FoundReport.status == "active",
            )
        )
    )
    for report in reports:
        for key in ("vehicle_id", "item_type", "description", "location", "found_at"):
            if key in changes:
                setattr(report, key, changes[key])
    await session.commit()
    return await get_item(session, item_id)


async def report_matches(
    session: AsyncSession, report_id: UUID
) -> ReportMatchesResponse:
    report = await session.get(FoundReport, report_id)
    if report is None:
        raise AppException(404, "FOUND_REPORT_NOT_FOUND", "Found report not found")
    item = await session.get(FoundItem, report.found_item_id)
    if item is None:
        raise AppException(409, "CANONICAL_ITEM_MISSING", "Canonical item is unavailable")
    canonical = await _canonical_item(session, item)
    rows = (
        await session.execute(
            select(Case, User.username)
            .join(User, Case.passenger_id == User.id)
            .where(Case.status != "closed")
            .order_by(Case.updated_at.desc(), Case.id.desc())
        )
    ).all()
    item_words = {word.casefold() for word in canonical.description.split() if len(word) > 2}
    results = []
    for case, passenger_username in rows:
        reasons = []
        score = 0
        if case.item_type.casefold() == canonical.item_type.casefold():
            score += 60
            reasons.append(MatchReason(field="item_type", message="نوع وسیله یکسان است"))
        overlap = item_words & {
            word.casefold() for word in case.description.split() if len(word) > 2
        }
        if overlap:
            score += min(40, 10 * len(overlap))
            reasons.append(
                MatchReason(
                    field="description",
                    message="واژه‌های مشترک: " + ", ".join(sorted(overlap)),
                )
            )
        results.append(
            ReportCaseMatch(
                case_id=case.id,
                tracking_code=case.tracking_code,
                title=case_title(case.item_type),
                item_type=case.item_type,
                status=case.status,
                passenger_username=passenger_username,
                score=score,
                reasons=reasons,
            )
        )
    results.sort(key=lambda row: (-row.score, row.tracking_code, str(row.case_id)))
    return ReportMatchesResponse(report_id=report.id, items=results, total=len(results))


async def matches(session: AsyncSession, case_id: UUID, agent_id: UUID) -> CaseMatchesResponse:
    case = await session.get(Case, case_id)
    if case is None or case.assigned_agent_id != agent_id:
        raise AppException(404, "CASE_NOT_FOUND", "Case not found")
    items = list(await session.scalars(
        select(FoundItem)
        .options(selectinload(FoundItem.reports))
        .where(FoundItem.status != "delivered", FoundItem.merged_into_item_id.is_(None))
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
