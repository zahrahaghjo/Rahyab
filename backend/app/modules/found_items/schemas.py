from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class FoundItemCreateRequest(BaseModel):
    vehicle_id: UUID
    item_type: str = Field(min_length=1, max_length=100)
    description: str = Field(min_length=1)
    location: str = Field(min_length=1, max_length=255)
    private_marker: str = Field(min_length=1)
    found_at: datetime

    @field_validator("item_type", "description", "location", "private_marker")
    @classmethod
    def non_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Value cannot be blank")
        return value.strip()


class FoundItemUpdateRequest(BaseModel):
    vehicle_id: UUID | None = None
    item_type: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, min_length=1)
    location: str | None = Field(default=None, min_length=1, max_length=255)
    private_marker: str | None = Field(default=None, min_length=1)
    found_at: datetime | None = None

    @field_validator("item_type", "description", "location", "private_marker")
    @classmethod
    def non_blank(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("Value cannot be blank")
        return value.strip() if value is not None else None

    @field_validator("vehicle_id", mode="before")
    @classmethod
    def vehicle_cannot_be_cleared(cls, value: object) -> object:
        if value is None:
            raise ValueError("Vehicle is required")
        return value


class FoundItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    vehicle_id: UUID
    item_type: str
    description: str
    location: str
    private_marker: str
    status: str
    found_at: datetime
    created_at: datetime
    reports: list["FoundReportResponse"] = []


class FoundReportResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tracking_code: str
    found_item_id: UUID
    item_status: str
    vehicle_id: UUID
    item_type: str
    description: str
    location: str
    found_at: datetime
    status: str
    merged_into_id: UUID | None


class FoundItemCreatedResponse(BaseModel):
    found_item_id: UUID
    found_report: FoundReportResponse


class FoundReportUpdateRequest(BaseModel):
    vehicle_id: UUID | None = None
    item_type: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, min_length=1)
    location: str | None = Field(default=None, min_length=1, max_length=255)
    found_at: datetime | None = None

    @field_validator("item_type", "description", "location")
    @classmethod
    def report_text_not_blank(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("Value cannot be blank")
        return value.strip() if value is not None else None

    @field_validator("vehicle_id", mode="before")
    @classmethod
    def vehicle_cannot_be_cleared(cls, value: object) -> object:
        if value is None:
            raise ValueError("Vehicle is required")
        return value


class VehicleOption(BaseModel):
    id: UUID
    model: str
    plate_number: str


class FoundReportListResponse(BaseModel):
    items: list[FoundReportResponse]
    total: int
    page: int
    page_size: int


class MergeReportsRequest(BaseModel):
    source_tracking_code: str = Field(min_length=1, max_length=50)
    target_tracking_code: str = Field(min_length=1, max_length=50)
    reason: str = Field(min_length=1, max_length=2000)

    @field_validator("source_tracking_code", "target_tracking_code", "reason")
    @classmethod
    def required_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Value cannot be blank")
        return value.strip()


class MergeReportsResponse(BaseModel):
    canonical_found_item_id: UUID
    canonical_tracking_code: str
    tracking_codes: list[str]
    item_status: str
    merged: bool


class MatchReason(BaseModel):
    field: str
    message: str


class DuplicateCandidate(BaseModel):
    report: FoundReportResponse
    score: int
    reasons: list[MatchReason]


class DuplicateCandidatesResponse(BaseModel):
    source_report: FoundReportResponse
    candidates: list[DuplicateCandidate]


class FoundItemListResponse(BaseModel):
    items: list[FoundItemResponse]
    total: int
    page: int
    page_size: int


class CaseMatchResponse(BaseModel):
    found_item: FoundItemResponse
    score: int
    reasons: list[MatchReason]


class CaseMatchesResponse(BaseModel):
    case_id: UUID
    items: list[CaseMatchResponse]
    total: int


class ReportCaseMatch(BaseModel):
    case_id: UUID
    tracking_code: str
    title: str
    item_type: str
    status: str
    passenger_username: str
    score: int
    reasons: list[MatchReason]


class ReportMatchesResponse(BaseModel):
    report_id: UUID
    items: list[ReportCaseMatch]
    total: int
