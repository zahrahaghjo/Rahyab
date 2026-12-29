import secrets

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException
from app.models import FoundItem, FoundReport, Vehicle
from app.modules.found_items.schemas import FoundItemCreateRequest, FoundItemCreatedResponse


def _tracking_code() -> str:
    return f"F-{secrets.randbelow(900_000) + 100_000}"


async def create_found_item(
    session: AsyncSession,
    payload: FoundItemCreateRequest,
) -> FoundItemCreatedResponse:
    await session.rollback()
    if payload.vehicle_id is not None:
        vehicle = await session.scalar(
            select(Vehicle.id).where(Vehicle.id == payload.vehicle_id)
        )
        if vehicle is None:
            await session.rollback()
            raise AppException(404, "VEHICLE_NOT_FOUND", "Vehicle not found")
        await session.rollback()

    for _ in range(5):
        item = FoundItem(
            vehicle_id=payload.vehicle_id,
            item_type=payload.item_type,
            description=payload.description,
            location=payload.location,
            private_marker=payload.private_marker,
            status="free",
            found_at=payload.found_at,
        )
        try:
            session.add(item)
            await session.flush()
            report = FoundReport(
                tracking_code=_tracking_code(),
                found_item_id=item.id,
                vehicle_id=payload.vehicle_id,
                item_type=payload.item_type,
                description=payload.description,
                location=payload.location,
                found_at=payload.found_at,
                status="active",
            )
            session.add(report)
            await session.flush()
            response = FoundItemCreatedResponse(
                found_item_id=item.id,
                found_report_id=report.id,
                tracking_code=report.tracking_code,
                vehicle_id=item.vehicle_id,
                item_type=item.item_type,
                description=item.description,
                location=item.location,
                private_marker=item.private_marker,
                status=item.status,
                found_at=item.found_at,
                created_at=item.created_at,
            )
            await session.commit()
            return response
        except IntegrityError:
            await session.rollback()

    raise AppException(409, "TRACKING_CODE_CONFLICT", "Could not create a unique tracking code")
