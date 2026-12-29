from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class DisputeLookup(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    ticket: str = Field(pattern=r"^[A-Za-z0-9_-]{3,64}$")
    reason: Literal["Payment dispute", "Subscription dispute", "Refund request", "Rental or PPV dispute"]
    kind: Literal["transaction", "invoice", "subscription", "payment", "rental"]
    reference: str = Field(min_length=1, max_length=255)
    page: int = Field(default=1, ge=1, le=10000)


class ArchiveRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    client_id: UUID
    purpose: Literal["Payment dispute", "Subscription dispute", "Tax review", "Legal request", "Compliance review"]
    case_number: str = Field(pattern=r"^[A-Za-z0-9_-]{3,64}$")


class ArchiveSearch(ArchiveRequest):
    kind: Literal["transaction", "invoice", "subscription", "payment", "rental", "archive"]
    reference: str = Field(min_length=1, max_length=255)


class ArchiveAction(ArchiveRequest):
    archive_id: UUID
    action: Literal["reveal", "export", "hold", "release", "history"]


class ArchiveSummary(BaseModel):
    archive_id: UUID
    deleted_at: datetime | None = None
    expires_at: datetime | None = None
    legal_hold: bool = False
    available: bool = False


class AuditEntry(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    actor_id: UUID | None
    created_at: datetime
    action: str
    reason: str


class ArchiveResult(ArchiveSummary):
    identity: dict[str, str] | None = None
    history: list[AuditEntry] | None = None