from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.dependencies import get_current_superadmin
from app.core.legal_archive import audit, read_identity
from app.models.client.content import UserVideoRental
from app.models.client.legal_archive import LegalArchive, LegalAudit
from app.models.client.payment import Invoice, Payment
from app.models.client.subscription import UserSubscription
from app.models.superadmin.client import Client
from app.schemas.compliance import ArchiveAction, ArchiveResult, ArchiveSearch, ArchiveSummary


def _private(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(dependencies=[Depends(_private)])


def _allowed(client_id: UUID, actor_id: UUID) -> bool:
    return str(actor_id) in settings.LEGAL_ARCHIVE_OPERATORS.get(str(client_id), [])


@router.get("/tenants")
async def tenants(db: AsyncSession = Depends(get_db), admin=Depends(get_current_superadmin)):
    allowed = [UUID(key) for key, actors in settings.LEGAL_ARCHIVE_OPERATORS.items() if str(admin.id) in actors]
    names = dict((await db.execute(select(Client.id, Client.name).where(Client.id.in_(allowed)))).all())
    return [{"id": key, "name": names.get(key, str(key))} for key in allowed]


def _summary(record: LegalArchive) -> ArchiveSummary:
    return ArchiveSummary(archive_id=record.id, deleted_at=record.deleted_at, expires_at=record.expires_at,
                          legal_hold=record.legal_hold, available=record.legal_hold or record.expires_at > datetime.now(timezone.utc))


async def _past_record(db, tenant, reference):
    return await db.scalar(select(LegalAudit.id).where(
        LegalAudit.client_id == tenant, LegalAudit.archive_id == reference, LegalAudit.action == "created",
    ).limit(1))


@router.post("/search", response_model=ArchiveSummary)
async def search(payload: ArchiveSearch, db: AsyncSession = Depends(get_db), admin=Depends(get_current_superadmin)):
    tenant = payload.client_id
    if not _allowed(tenant, admin.id):
        raise HTTPException(403, "Compliance access required")
    reference = payload.reference
    if payload.kind not in ("invoice", "transaction"):
        try:
            reference = UUID(reference)
        except ValueError:
            raise HTTPException(422, "A UUID is required for this reference.") from None
    query = select(LegalArchive).where(LegalArchive.client_id == tenant)
    if payload.kind == "archive":
        query = query.where(LegalArchive.id == reference)
    else:
        model, column = {
            "transaction": (Payment, Payment.gateway_transaction_id), "invoice": (Invoice, Invoice.invoice_number),
            "subscription": (UserSubscription, UserSubscription.id), "payment": (Payment, Payment.id),
            "rental": (UserVideoRental, UserVideoRental.id),
        }[payload.kind]
        users = (await db.scalars(select(model.user_id).where(model.client_id == tenant, column == reference).distinct().limit(2))).all()
        if len(users) > 1:
            raise HTTPException(409, "Ambiguous reference. Use a unique payment or archive ID.")
        query = query.where(LegalArchive.user_id.in_(users))
    record = await db.scalar(query)
    reason = f"{payload.purpose}: {payload.case_number} ({payload.kind})"
    if record:
        summary = _summary(record)
    elif payload.kind == "archive" and await _past_record(db, tenant, reference):
        summary = ArchiveSummary(archive_id=reference)
    else:
        raise HTTPException(404, "No archived account matches this reference.")
    db.add(LegalAudit(client_id=tenant, archive_id=summary.archive_id, actor_id=admin.id, action="search", reason=reason))
    await db.commit()
    return summary


@router.post("/action", response_model=ArchiveResult, response_model_exclude_none=True)
async def perform(payload: ArchiveAction, db: AsyncSession = Depends(get_db), admin=Depends(get_current_superadmin)):
    tenant, reference, action = payload.client_id, payload.archive_id, payload.action
    if not _allowed(tenant, admin.id):
        raise HTTPException(403, "Compliance access required")
    record = await db.scalar(select(LegalArchive).where(
        LegalArchive.client_id == tenant, LegalArchive.id == reference,
    ).with_for_update())
    reason = f"{payload.purpose}: {payload.case_number}"
    if action == "history":
        if not record and not await _past_record(db, tenant, reference):
            raise HTTPException(404, "Archive not found")
        db.add(LegalAudit(client_id=tenant, archive_id=reference, actor_id=admin.id, action=action, reason=reason))
        await db.flush()
        history = (await db.scalars(select(LegalAudit).where(
            LegalAudit.client_id == tenant, LegalAudit.archive_id == reference,
        ).order_by(LegalAudit.created_at.desc()).limit(100))).all()
        summary = _summary(record) if record else ArchiveSummary(archive_id=reference)
        result = ArchiveResult(**summary.model_dump(), history=history)
    else:
        if not record or not _summary(record).available:
            raise HTTPException(404, "Archive unavailable or expired")
        if action in ("hold", "release"):
            if record.legal_hold == (action == "hold"):
                raise HTTPException(409, "Hold state changed. Search again.")
            record.legal_hold = action == "hold"
        audit(db, record, admin.id, action, reason)
        result = ArchiveResult(**_summary(record).model_dump())
        if action in ("reveal", "export"):
            result.identity = read_identity(record)
        elif not result.available:
            audit(db, record, None, "purged", "Retention expired after hold release")
            await db.delete(record)
    await db.commit()
    return result