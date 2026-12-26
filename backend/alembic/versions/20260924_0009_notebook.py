"""Keep private planning material separate from published story context."""

import sqlalchemy as sa
from alembic import op

revision = "20260924_0009"
down_revision = "20260903_0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("projects"):
        return
    columns = {c["name"] for c in inspector.get_columns("projects")}
    if "notebook" not in columns:
        op.add_column("projects", sa.Column("notebook", sa.JSON(), nullable=True))
    if "notebook_version" not in columns:
        op.add_column(
            "projects",
            sa.Column("notebook_version", sa.Integer(), nullable=False, server_default="0"),
        )


def downgrade() -> None:
    if not sa.inspect(op.get_bind()).has_table("projects"):
        return
    op.drop_column("projects", "notebook_version")
    op.drop_column("projects", "notebook")
