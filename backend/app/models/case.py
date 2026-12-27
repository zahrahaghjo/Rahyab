
import uuid
from datetime import datetime

from sqlalchemy import (
    DateTime,ForeignKey,String,Text,Uuid,func)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class Case(Base):
    __tablename__ = "cases"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)

    passenger_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False,index=True)

    trip_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("trips.id", ondelete="RESTRICT"), nullable=False,index=True)

    assigned_agent_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)

    item_type: Mapped[str] = mapped_column(
        String(100), nullable=False)

    description: Mapped[str] = mapped_column(
        Text, nullable=False)

    status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="open")

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),server_default=func.now(),nullable=False)
