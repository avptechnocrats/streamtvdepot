"""Add broadcast rights declarations to videos."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "r3s4t5u6v7w8"
down_revision = "q2r3s4t5u6v7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("content_videos")}
    if "broadcast_rights" not in columns:
        op.add_column(
            "content_videos",
            sa.Column("broadcast_rights", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        )

    op.execute("""
        UPDATE content_videos
        SET broadcast_rights = jsonb_strip_nulls(
            jsonb_build_object(
                'permitted', true,
                'evidence_reference', broadcast_rights->>'evidence_reference',
                'declared_by', broadcast_rights->>'declared_by',
                'declared_at', broadcast_rights->>'declared_at'
            )
        )
        WHERE is_active = true
          AND status::text = 'published'
          AND (
              broadcast_rights IS NULL
              OR broadcast_rights = '{}'::jsonb
              OR broadcast_rights->>'permitted' IS NULL
          );
    """)


def downgrade() -> None:
    op.drop_column("content_videos", "broadcast_rights")