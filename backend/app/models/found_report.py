
import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,DateTime,ForeignKey,String,Text,Uuid,func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

if TYPE_CHECKING:
    from app.models.found_item import FoundItem


class FoundReport(Base):
    __tablename__ = "found_reports"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,default=uuid.uuid4)

    tracking_code: Mapped[str] = mapped_column(
        String(50),
        unique=True,nullable=False,index=True)

    found_item_id: Mapped[uuid.UUID] = mapped_column(
    Uuid(as_uuid=True),
    ForeignKey("found_items.id", ondelete="RESTRICT"),
    nullable=False,
    index=True)

    vehicle_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("vehicles.id", ondelete="RESTRICT"), nullable=True, index=True)

    item_type: Mapped[str] = mapped_column(
        String(100), nullable=False)

    description: Mapped[str] = mapped_column(
        Text, nullable=False)

    location: Mapped[str] = mapped_column(
        String(255), nullable=False)

    found_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False)

    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="active",server_default="active" )

    merged_into_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("found_reports.id", ondelete="RESTRICT"), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(), nullable=False)

    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'merged')",
            name="ck_found_reports_status",
        ),
        CheckConstraint(
            "merged_into_id IS NULL OR merged_into_id != id",
            name="ck_found_reports_no_self_merge",
        ),
        CheckConstraint(
            "(status = 'merged' AND merged_into_id IS NOT NULL) "
            "OR (status = 'active' AND merged_into_id IS NULL)",
            name="ck_found_reports_merge_consistency",
        ),
    )

    found_item: Mapped["FoundItem"] = relationship(back_populates="reports")
