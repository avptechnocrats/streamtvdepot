import uuid
from datetime import datetime

from sqlalchemy import DateTime, Index, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDMixin


class LegalArchive(Base, UUIDMixin):
    __tablename__ = "deleted_user_legal_archive"
    __table_args__ = (
        UniqueConstraint("client_id", "user_id", name="uq_legal_archive_viewer"),
        Index("ix_legal_archive_expiry", "expires_at"),
    )

    client_id: Mapped[uuid.UUID]
    user_id: Mapped[uuid.UUID]
    ciphertext: Mapped[str] = mapped_column(Text)
    deleted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    legal_hold: Mapped[bool] = mapped_column(default=False)


class LegalAudit(Base, UUIDMixin):
    __tablename__ = "deleted_user_legal_audit"
    __table_args__ = (Index("ix_legal_audit_request", "client_id", "archive_id", "created_at"),)

    client_id: Mapped[uuid.UUID]
    archive_id: Mapped[uuid.UUID]
    actor_id: Mapped[uuid.UUID | None]
    action: Mapped[str] = mapped_column(String(32))
    reason: Mapped[str] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())