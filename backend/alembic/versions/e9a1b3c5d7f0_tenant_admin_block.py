"""Separate tenant administration access from storefront availability."""

from alembic import op
import sqlalchemy as sa

revision = "e9a1b3c5d7f0"
down_revision = "d8e0f2a4b6c8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = sa.inspect(op.get_bind()).get_columns("clients")
    if not any(column["name"] == "admin_access_blocked" for column in columns):
        op.add_column("clients", sa.Column("admin_access_blocked", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    op.drop_column("clients", "admin_access_blocked")