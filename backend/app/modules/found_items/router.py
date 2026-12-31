from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.core.error_schemas import ErrorResponse
from app.models.user import User
from app.modules.auth.dependencies import SessionDependency, require_roles
from app.modules.found_items import service
from app.modules.found_items.schemas import (
    CaseMatchesResponse,
    FoundItemCreateRequest,
    FoundItemCreatedResponse,
    FoundItemListResponse,
    FoundItemResponse,
    FoundItemUpdateRequest,
    FoundReportListResponse,
    FoundReportResponse,
    FoundReportUpdateRequest,
    MergeReportsRequest,
    MergeReportsResponse,
    DuplicateCandidatesResponse,
    ReportMatchesResponse,
    VehicleOption,
)

Agent = Annotated[User, Depends(require_roles("agent", "admin"))]
router = APIRouter(tags=["Found items"], responses={code: {"model": ErrorResponse} for code in (401, 403, 404, 409, 422)})


@router.get("/vehicles", response_model=list[VehicleOption])
async def list_vehicles(_: Agent, session: SessionDependency) -> list[VehicleOption]:
    return await service.list_vehicles(session)


@router.post("/found-items", response_model=FoundItemCreatedResponse, status_code=201)
async def create_found_item(body: FoundItemCreateRequest, _: Agent, session: SessionDependency) -> FoundItemCreatedResponse:
    return await service.create(session, body)


@router.get("/found-items", response_model=FoundItemListResponse)
async def list_found_items(
    _: Agent, session: SessionDependency, page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100), q: str | None = None,
    item_type: str | None = None, vehicle_id: UUID | None = None, status: str | None = None,
) -> FoundItemListResponse:
    return await service.list_items(session, page=page, page_size=page_size, query=q, item_type=item_type, vehicle_id=vehicle_id, status=status)


@router.get("/found-items/{item_id}", response_model=FoundItemResponse)
async def get_found_item(item_id: UUID, _: Agent, session: SessionDependency) -> FoundItemResponse:
    return await service.get_item(session, item_id)


@router.patch("/found-items/{item_id}", response_model=FoundItemResponse)
async def update_found_item(item_id: UUID, body: FoundItemUpdateRequest, _: Agent, session: SessionDependency) -> FoundItemResponse:
    return await service.update(session, item_id, body)


@router.get("/found-reports", response_model=FoundReportListResponse)
async def list_found_reports(
    _: Agent, session: SessionDependency, page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100), q: str | None = None,
    item_type: str | None = None, vehicle_id: UUID | None = None, status: str | None = None,
) -> FoundReportListResponse:
    return await service.list_reports(
        session, page=page, page_size=page_size, query=q,
        item_type=item_type, vehicle_id=vehicle_id, status=status,
    )


@router.patch("/found-reports/{report_id}", response_model=FoundReportResponse)
async def update_found_report(
    report_id: UUID, body: FoundReportUpdateRequest, _: Agent, session: SessionDependency
) -> FoundReportResponse:
    return await service.update_report(session, report_id, body)


@router.post("/found-reports/merge", response_model=MergeReportsResponse)
async def merge_reports(body: MergeReportsRequest, agent: Agent, session: SessionDependency) -> MergeReportsResponse:
    return await service.merge_reports(session, agent.id, body)


@router.get("/found-reports/{report_id}/duplicates", response_model=DuplicateCandidatesResponse)
async def find_report_duplicates(report_id: UUID, _: Agent, session: SessionDependency) -> DuplicateCandidatesResponse:
    return await service.duplicate_candidates(session, report_id)


@router.get("/found-reports/{report_id}/matches", response_model=ReportMatchesResponse)
async def get_report_matches(report_id: UUID, _: Agent, session: SessionDependency) -> ReportMatchesResponse:
    return await service.report_matches(session, report_id)


@router.get("/cases/{case_id}/matches", response_model=CaseMatchesResponse)
async def get_case_matches(case_id: UUID, agent: Agent, session: SessionDependency) -> CaseMatchesResponse:
    return await service.matches(session, case_id, agent.id)
