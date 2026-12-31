"""Track timeline preview generation per tenant and HLS output."""
import sqlalchemy as sa
from alembic import op

revision = "f217bcfd8512"
down_revision = "e9a1b3c5d7f0"


def upgrade():
    if not sa.inspect(op.get_bind()).has_table("scrub_jobs"):
        op.create_table(
            "scrub_jobs",
            sa.Column("client_id", sa.UUID(), sa.ForeignKey("clients.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("manifest", sa.Text(), primary_key=True),
            sa.Column("status", sa.String(16), nullable=False),
            sa.Column("generation", sa.UUID(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("error", sa.Text()),
        )
    if not any(index["name"] == "ix_scrub_jobs_status" for index in sa.inspect(op.get_bind()).get_indexes("scrub_jobs")):
        op.create_index("ix_scrub_jobs_status", "scrub_jobs", ["status"])


def downgrade():
    op.drop_table("scrub_jobs")