from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.models.trip import Trip
from app.models.vehicle import Vehicle
from app.modules.trips.schemas import TripListResponse, TripResponse


def _trip_response(trip: Trip, vehicle: Vehicle) -> TripResponse:
    return TripResponse(
        id=trip.id,
        vehicle_id=trip.vehicle_id,
        vehicle_model=vehicle.model,
        vehicle_plate_number=vehicle.plate_number,
        started_at=trip.started_at,
        ended_at=trip.ended_at,
    )


async def list_passenger_trips(
    session: AsyncSession,
    passenger_id: UUID,
    page: int,
    page_size: int,
) -> TripListResponse:
    total_result = await session.execute(
        select(func.count()).select_from(Trip).where(Trip.passenger_id == passenger_id)
    )
    total = total_result.scalar_one()

    result = await session.execute(
        select(Trip, Vehicle)
        .join(Vehicle, Trip.vehicle_id == Vehicle.id)
        .where(Trip.passenger_id == passenger_id)
        .order_by(Trip.started_at.desc(), Trip.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )

    return TripListResponse(
        items=[_trip_response(trip, vehicle) for trip, vehicle in result.all()],
        total=total,
        page=page,
        page_size=page_size,
    )


async def get_passenger_trip(
    session: AsyncSession,
    passenger_id: UUID,
    trip_id: UUID,
) -> TripResponse:
    result = await session.execute(
        select(Trip, Vehicle)
        .join(Vehicle, Trip.vehicle_id == Vehicle.id)
        .where(Trip.id == trip_id, Trip.passenger_id == passenger_id)
    )
    row = result.one_or_none()
    if row is None:
        raise AppException(404, "TRIP_NOT_FOUND", "Trip not found")

    trip, vehicle = row
    return _trip_response(trip, vehicle)
