import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDMixin


class PlaybackAnalyticsSession(Base, UUIDMixin):
    __tablename__ = "playback_analytics_sessions"
    __table_args__ = (
        UniqueConstraint("client_id", "session_id", name="uq_playback_analytics_client_session"),
        Index("ix_playback_analytics_client_started", "client_id", "started_at"),
        Index("ix_playback_analytics_client_content", "client_id", "content_type", "content_id", "started_at"),
    )

    client_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("end_users.id", ondelete="SET NULL"))
    session_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    content_type: Mapped[str] = mapped_column(String(20), nullable=False)
    content_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    platform: Mapped[str] = mapped_column(String(20), nullable=False)
    country: Mapped[str | None] = mapped_column(String(2))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    started: Mapped[bool] = mapped_column(Boolean, server_default="false", nullable=False)
    last_sequence: Mapped[int] = mapped_column(Integer, server_default="0", nullable=False)
    watch_seconds: Mapped[int] = mapped_column(Integer, server_default="0", nullable=False)
    max_position_seconds: Mapped[int] = mapped_column(Integer, server_default="0", nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, server_default="0", nullable=False)
    completed: Mapped[bool] = mapped_column(Boolean, server_default="false", nullable=False)
    error_count: Mapped[int] = mapped_column(Integer, server_default="0", nullable=False)
    buffer_count: Mapped[int] = mapped_column(Integer, server_default="0", nullable=False)


class PlaybackActivityInterval(Base, UUIDMixin):
    __tablename__ = "playback_activity_intervals"
    __table_args__ = (
        Index("uq_playback_activity_open", "session_id", unique=True, postgresql_where=text("ended_at IS NULL")),
        Index("ix_playback_activity_client_started", "client_id", "started_at"),
    )

    client_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("clients.id", ondelete="CASCADE"), nullable=False)
    session_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("playback_analytics_sessions.id", ondelete="CASCADE"), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))