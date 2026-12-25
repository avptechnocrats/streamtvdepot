"""add playback analytics sessions"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "f1a2b3c4d5e6"
down_revision = "r3s4t5u6v7w8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("playback_analytics_sessions"):
        op.create_table(
            "playback_analytics_sessions",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("client_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("end_users.id", ondelete="SET NULL")),
            sa.Column("session_id", postgresql.UUID(as_uuid=True), nullable=False),
            sa.Column("content_type", sa.String(20), nullable=False),
            sa.Column("content_id", postgresql.UUID(as_uuid=True), nullable=False),
            sa.Column("platform", sa.String(20), nullable=False),
            sa.Column("country", sa.String(2)),
            sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("last_seen_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("started", sa.Boolean(), server_default=sa.false(), nullable=False),
            sa.Column("last_sequence", sa.Integer(), server_default="0", nullable=False),
            sa.Column("watch_seconds", sa.Integer(), server_default="0", nullable=False),
            sa.Column("max_position_seconds", sa.Integer(), server_default="0", nullable=False),
            sa.Column("duration_seconds", sa.Integer(), server_default="0", nullable=False),
            sa.Column("completed", sa.Boolean(), server_default=sa.false(), nullable=False),
            sa.Column("error_count", sa.Integer(), server_default="0", nullable=False),
            sa.Column("buffer_count", sa.Integer(), server_default="0", nullable=False),
            sa.UniqueConstraint("client_id", "session_id", name="uq_playback_analytics_client_session"),
        )
    inspector = sa.inspect(op.get_bind())
    existing_columns = {column["name"] for column in inspector.get_columns("playback_analytics_sessions")}
    if "country" not in existing_columns:
        op.add_column("playback_analytics_sessions", sa.Column("country", sa.String(2)))
    if "last_sequence" not in existing_columns:
        op.add_column("playback_analytics_sessions", sa.Column("last_sequence", sa.Integer(), server_default="0", nullable=False))
    existing_indexes = {index["name"] for index in inspector.get_indexes("playback_analytics_sessions")}
    if "ix_playback_analytics_client_started" not in existing_indexes:
        op.create_index("ix_playback_analytics_client_started", "playback_analytics_sessions", ["client_id", "started_at"])
    if "ix_playback_analytics_client_content" not in existing_indexes:
        op.create_index("ix_playback_analytics_client_content", "playback_analytics_sessions", ["client_id", "content_type", "content_id", "started_at"])
    if not inspector.has_table("playback_activity_intervals"):
        op.create_table(
            "playback_activity_intervals",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("client_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("clients.id", ondelete="CASCADE"), nullable=False),
            sa.Column("session_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("playback_analytics_sessions.id", ondelete="CASCADE"), nullable=False),
            sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("last_seen_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("ended_at", sa.DateTime(timezone=True)),
        )
    activity_indexes = {index["name"] for index in sa.inspect(op.get_bind()).get_indexes("playback_activity_intervals")}
    if "uq_playback_activity_open" not in activity_indexes:
        op.create_index("uq_playback_activity_open", "playback_activity_intervals", ["session_id"], unique=True, postgresql_where=sa.text("ended_at IS NULL"))
    if "ix_playback_activity_client_started" not in activity_indexes:
        op.create_index("ix_playback_activity_client_started", "playback_activity_intervals", ["client_id", "started_at"])


def downgrade() -> None:
    op.drop_table("playback_activity_intervals")
    op.drop_table("playback_analytics_sessions")