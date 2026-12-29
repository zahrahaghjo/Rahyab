from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database.session import get_session
from app.models.user import User
from app.modules.auth.dependencies import require_roles
from app.modules.trips.schemas import TripListResponse, TripResponse
from app.modules.trips.service import get_passenger_trip, list_passenger_trips


router = APIRouter(prefix="/trips")
SessionDependency = Annotated[AsyncSession, Depends(get_session)]
PassengerDependency = Annotated[User, Depends(require_roles("passenger"))]


@router.get("", response_model=TripListResponse)
async def list_trips(
    session: SessionDependency,
    passenger: PassengerDependency,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 10,
) -> TripListResponse:
    return await list_passenger_trips(session, passenger.id, page, page_size)


@router.get("/{trip_id}", response_model=TripResponse)
async def get_trip(
    trip_id: UUID,
    session: SessionDependency,
    passenger: PassengerDependency,
) -> TripResponse:
    return await get_passenger_trip(session, passenger.id, trip_id)
