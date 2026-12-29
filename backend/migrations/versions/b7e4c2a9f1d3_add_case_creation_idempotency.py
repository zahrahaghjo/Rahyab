"""Add scoped idempotency key for case creation."""

import sqlalchemy as sa
from alembic import op

revision = "b7e4c2a9f1d3"
down_revision = "9c2f7a41d6b8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "cases",
        sa.Column("client_message_id", sa.String(length=100), nullable=True),
    )
    op.create_index(
        "uq_cases_passenger_client_message",
        "cases",
        ["passenger_id", "client_message_id"],
        unique=True,
        postgresql_where=sa.text("client_message_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_cases_passenger_client_message", table_name="cases")
    op.drop_column("cases", "client_message_id")
