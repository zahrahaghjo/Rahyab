"""Add case tracking code and revision."""

import secrets

import sqlalchemy as sa
from alembic import context, op

revision = "9c2f7a41d6b8"
down_revision = "348cbd27df02"
branch_labels = None
depends_on = None


def _new_tracking_code(used: set[str]) -> str:
    while True:
        code = f"RY-{secrets.randbelow(900_000) + 100_000}"
        if code not in used:
            used.add(code)
            return code


def upgrade() -> None:
    op.add_column("cases", sa.Column("tracking_code", sa.String(length=50), nullable=True))

    if context.is_offline_mode():
        op.execute(
            sa.text(
                "UPDATE cases AS c "
                "SET tracking_code = 'RY-' || (100000 + r.rn)::text "
                "FROM (SELECT id, row_number() OVER (ORDER BY id) AS rn FROM cases) AS r "
                "WHERE c.id = r.id"
            )
        )
    else:
        cases = sa.table(
            "cases",
            sa.column("id", sa.Uuid()),
            sa.column("tracking_code", sa.String(length=50)),
        )
        connection = op.get_bind()
        used = set(
            connection.execute(
                sa.select(cases.c.tracking_code).where(cases.c.tracking_code.is_not(None))
            ).scalars()
        )
        missing_ids = list(
            connection.execute(
                sa.select(cases.c.id).where(cases.c.tracking_code.is_(None))
            ).scalars()
        )
        for case_id in missing_ids:
            connection.execute(
                cases.update()
                .where(cases.c.id == case_id)
                .values(tracking_code=_new_tracking_code(used))
            )

    with op.batch_alter_table("cases") as batch_op:
        batch_op.alter_column(
            "tracking_code",
            existing_type=sa.String(length=50),
            nullable=False,
        )
        batch_op.create_index("ix_cases_tracking_code", ["tracking_code"], unique=True)
        batch_op.add_column(
            sa.Column("revision", sa.Integer(), server_default=sa.text("0"), nullable=False)
        )
        batch_op.create_check_constraint(
            "ck_cases_revision_non_negative",
            "revision >= 0",
        )


def downgrade() -> None:
    with op.batch_alter_table("cases") as batch_op:
        batch_op.drop_constraint("ck_cases_revision_non_negative", type_="check")
        batch_op.drop_index("ix_cases_tracking_code")
        batch_op.drop_column("revision")
        batch_op.drop_column("tracking_code")
