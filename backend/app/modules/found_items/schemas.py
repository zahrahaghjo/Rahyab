from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class FoundItemCreateRequest(BaseModel):
    vehicle_id: UUID | None = None
    item_type: str = Field(min_length=1, max_length=100)
    description: str = Field(min_length=1)
    location: str = Field(min_length=1, max_length=255)
    private_marker: str = Field(min_length=1)
    found_at: datetime

    @field_validator("item_type", "description", "location", "private_marker")
    @classmethod
    def reject_blank_values(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Value cannot be blank")
        return value.strip()


class FoundItemCreatedResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    found_item_id: UUID
    found_report_id: UUID
    tracking_code: str
    vehicle_id: UUID | None
    item_type: str
    description: str
    location: str
    private_marker: str
    status: str
    found_at: datetime
    created_at: datetime
