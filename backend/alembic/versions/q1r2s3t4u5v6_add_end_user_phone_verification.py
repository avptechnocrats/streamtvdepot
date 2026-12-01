"""Add verified phone status for end-user authentication."""

from alembic import op
import sqlalchemy as sa

revision = "q1r2s3t4u5v6"
down_revision = "p1q2r3s4t5u6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("end_users")}
    if "is_phone_verified" not in columns:
        op.add_column("end_users", sa.Column("is_phone_verified", sa.Boolean(), nullable=False, server_default=sa.false()))
    indexes = {index["name"] for index in sa.inspect(op.get_bind()).get_indexes("end_users")}
    if "uq_end_users_verified_phone_per_client" not in indexes:
        op.create_index(
            "uq_end_users_verified_phone_per_client", "end_users",
            ["client_id", sa.text("regexp_replace(phone, '[^0-9]', '', 'g')")],
            unique=True, postgresql_where=sa.text("is_phone_verified IS TRUE"),
        )


def downgrade() -> None:
    op.drop_index("uq_end_users_verified_phone_per_client", table_name="end_users")
    op.drop_column("end_users", "is_phone_verified")