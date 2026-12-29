import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_client_admin, require_permissions
from app.core.legal_archive import read_identity
from app.models.client.content import UserVideoRental
from app.models.client.legal_archive import LegalArchive, LegalAudit
from app.models.client.payment import Invoice, Payment
from app.models.client.subscription import UserSubscription
from app.models.client.user import EndUser
from app.schemas.compliance import DisputeLookup

router = APIRouter()
PAGE_SIZE = 20


def masked_contact(identity: dict) -> dict:
    name = identity.get("full_name", "").strip()
    email = identity.get("email", "").strip()
    digits = "".join(char for char in identity.get("phone", "") if char.isdigit())
    return {
        "name": name[:1] + "***" if name else None,
        "email": email[:1] + "***@***" if email else None,
        "phone": "***" + digits[-2:] if len(digits) > 4 else None,
    }


@router.post("/deleted-accounts/lookup", dependencies=[Depends(require_permissions(
    "audience.manage", "audience.tickets.manage", "monetization.view",
    "audience.subscriptions.view", "audience.rent_ppv.view",
))])
async def lookup_deleted_account(payload: DisputeLookup, response: Response, db: AsyncSession = Depends(get_db),
                                 admin=Depends(get_current_client_admin)):
    response.headers["Cache-Control"] = "private, no-store"
    tenant = admin._client_id
    model, column = {
        "invoice": (Invoice, Invoice.invoice_number), "transaction": (Payment, Payment.gateway_transaction_id),
        "payment": (Payment, Payment.id), "subscription": (UserSubscription, UserSubscription.id),
        "rental": (UserVideoRental, UserVideoRental.id),
    }[payload.kind]
    reference = payload.reference
    if payload.kind not in ("invoice", "transaction"):
        try:
            reference = uuid.UUID(reference)
        except ValueError:
            raise HTTPException(422, "A UUID is required for this reference.") from None
    matches = (await db.scalars(select(model.user_id).where(
        model.client_id == tenant, column == reference,
    ).distinct().limit(2))).all()
    record = None
    if len(matches) == 1:
        record = await db.scalar(select(LegalArchive).join(EndUser, EndUser.id == LegalArchive.user_id).where(
            LegalArchive.client_id == tenant, LegalArchive.user_id == matches[0],
            EndUser.client_id == tenant, EndUser.deleted_at.is_not(None),
        ).with_for_update(of=LegalArchive))
    available = record and (record.legal_hold or record.expires_at > datetime.now(timezone.utc))
    db.add(LegalAudit(client_id=tenant, archive_id=record.id if record else uuid.uuid4(), actor_id=admin.id,
                      action="tenant_lookup" if available else "tenant_lookup_miss",
                      reason=f"{payload.reason}: {payload.ticket} ({payload.kind}, page {payload.page})"))
    if not available:
        await db.commit()
        raise HTTPException(404, "No unique retained account matches this reference.")

    result = {"deleted_at": record.deleted_at, "contact": masked_contact(read_identity(record)), "more": False}
    histories = {
        "payments": (Payment, [Payment.id, Payment.gateway_transaction_id, Payment.reference_type, Payment.reference_id,
                               Payment.amount, Payment.currency, Payment.status, Payment.paid_at, Payment.refunded_at, Payment.created_at]),
        "invoices": (Invoice, [Invoice.invoice_number, Invoice.payment_id, Invoice.issued_at, Invoice.amount, Invoice.currency]),
        "subscriptions": (UserSubscription, [UserSubscription.id, UserSubscription.plan_id, UserSubscription.status,
                                              UserSubscription.started_at, UserSubscription.expires_at, UserSubscription.cancelled_at,
                                              UserSubscription.content_id, UserSubscription.payment_id]),
        "rentals": (UserVideoRental, [UserVideoRental.id, UserVideoRental.rental_id, UserVideoRental.amount_paid,
                                      UserVideoRental.rented_at, UserVideoRental.expires_at]),
    }
    for key, (source, fields) in histories.items():
        rows = (await db.execute(select(*fields).where(
            source.client_id == tenant, source.user_id == record.user_id,
        ).order_by(source.created_at.desc(), source.id.desc()).offset((payload.page - 1) * PAGE_SIZE).limit(PAGE_SIZE + 1))).mappings().all()
        result[key] = [dict(row) for row in rows[:PAGE_SIZE]]
        if len(rows) > PAGE_SIZE:
            result["more"] = True
    await db.commit()
    return result