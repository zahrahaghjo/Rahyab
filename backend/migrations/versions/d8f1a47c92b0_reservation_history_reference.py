import sqlalchemy as sa
from alembic import op

revision = "d8f1a47c92b0"
down_revision = ("348cbd27df02", "b7e4c2a9f1d3")
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "case_history",
        sa.Column("reservation_id", sa.Uuid(), nullable=True),
    )
    op.create_foreign_key(
        "fk_case_history_reservation_id_reservations",
        "case_history",
        "reservations",
        ["reservation_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_case_history_reservation_id",
        "case_history",
        ["reservation_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_case_history_reservation_id", table_name="case_history")
    op.drop_constraint(
        "fk_case_history_reservation_id_reservations",
        "case_history",
        type_="foreignkey",
    )
    op.drop_column("case_history", "reservation_id")
