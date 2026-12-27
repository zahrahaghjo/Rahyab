
import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,DateTime,ForeignKey,Index,String,Text,Uuid,func,text)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class Reservation(Base):
    __tablename__ = "reservations"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4 )

    found_report_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("found_reports.id", ondelete="RESTRICT"),
        nullable=False, index=True )

    agent_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False )

    case_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("cases.id", ondelete="RESTRICT"),
        nullable=False, index=True )

    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="active" )

    reason: Mapped[str | None] = mapped_column(
        Text, nullable=True )

    cancelled_reason: Mapped[str | None] = mapped_column(
        Text, nullable=True )

    reserved_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False )

    cancelled_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True )

    delivered_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True )

    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'cancelled', 'delivered')",
            name="ck_reservations_status",
        ),
        Index(
            "uq_reservations_active_report",
            "found_report_id",
            unique=True,
            postgresql_where=text("status = 'active'"),
        ),
        Index(
            "uq_reservations_active_case",
            "case_id",
            unique=True,
            postgresql_where=text("status = 'active'"),
        ),
    )
