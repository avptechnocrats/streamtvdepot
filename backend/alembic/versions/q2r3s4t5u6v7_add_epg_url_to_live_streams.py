"""Add XMLTV feed URL to live streams."""

from alembic import op
import sqlalchemy as sa


revision = "q2r3s4t5u6v7"
down_revision = "q1r2s3t4u5v6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("content_live_streams"):
        return
    columns = {column["name"] for column in inspector.get_columns("content_live_streams")}
    if "epg_url" not in columns:
        op.add_column("content_live_streams", sa.Column("epg_url", sa.Text(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if inspector.has_table("content_live_streams"):
        columns = {column["name"] for column in inspector.get_columns("content_live_streams")}
        if "epg_url" in columns:
            op.drop_column("content_live_streams", "epg_url")