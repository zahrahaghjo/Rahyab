from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class TripResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    vehicle_id: UUID
    vehicle_model: str
    vehicle_plate_number: str
    started_at: datetime
    ended_at: datetime | None


class TripListResponse(BaseModel):
    items: list[TripResponse]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1)
