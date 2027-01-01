"""Require a registered vehicle for found items and reports.

Revision ID: e61a7f2c9b30
Revises: f3b8c1d6e2a4
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e61a7f2c9b30"
down_revision: Union[str, Sequence[str], None] = "f3b8c1d6e2a4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    for table in ("found_items", "found_reports"):
        missing = bind.execute(
            sa.text(f"SELECT count(*) FROM {table} WHERE vehicle_id IS NULL")
        ).scalar_one()
        if missing:
            raise RuntimeError(
                f"Cannot require vehicle_id: {table} contains {missing} rows without a vehicle. "
                "Assign each existing record to its verified vehicle, then rerun this migration."
            )

    with op.batch_alter_table("found_items") as batch_op:
        batch_op.alter_column(
            "vehicle_id",
            existing_type=sa.Uuid(),
            nullable=False,
        )
    with op.batch_alter_table("found_reports") as batch_op:
        batch_op.alter_column(
            "vehicle_id",
            existing_type=sa.Uuid(),
            nullable=False,
        )


def downgrade() -> None:
    with op.batch_alter_table("found_reports") as batch_op:
        batch_op.alter_column(
            "vehicle_id",
            existing_type=sa.Uuid(),
            nullable=True,
        )
    with op.batch_alter_table("found_items") as batch_op:
        batch_op.alter_column(
            "vehicle_id",
            existing_type=sa.Uuid(),
            nullable=True,
        )
