import json
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from fastapi import HTTPException
from sqlalchemy import delete, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import hash_password
from app.models.auth.password_reset import PasswordResetToken, ResetUserType
from app.models.client.content import UserVideoRental
from app.models.client.legal_archive import LegalArchive, LegalAudit
from app.models.client.notification import UserNotification
from app.models.client.payment import Invoice, Payment
from app.models.client.playback_analytics import PlaybackAnalyticsSession
from app.models.client.subscription import SubscriptionStatus, UserSubscription
from app.models.client.ticket import SupportTicket
from app.models.client.user import EndUser, UserWatchlist


def _cipher() -> MultiFernet:
    try:
        return MultiFernet([Fernet(key.encode()) for key in settings.LEGAL_ARCHIVE_KEYS])
    except ValueError:
        raise HTTPException(503, "Legal archive encryption is unavailable.") from None


def audit(db: AsyncSession, record: LegalArchive, actor_id: uuid.UUID | None, action: str, reason: str) -> None:
    db.add(LegalAudit(client_id=record.client_id, archive_id=record.id, actor_id=actor_id, action=action, reason=reason))


def read_identity(record: LegalArchive) -> dict:
    try:
        data = json.loads(_cipher().decrypt(record.ciphertext.encode()))
    except (InvalidToken, ValueError):
        raise HTTPException(503, "Archived identity is unavailable.") from None
    if data["binding"] != [str(record.client_id), str(record.user_id), str(record.id)]:
        raise HTTPException(503, "Archive identity mismatch.")
    return data["identity"]


async def _archive_financial_identity(db: AsyncSession, user: EndUser, actor_id: uuid.UUID, now: datetime) -> None:
    matches = [select(model.id).where(model.client_id == user.client_id, model.user_id == user.id)
               for model in (Payment, Invoice, UserSubscription, UserVideoRental)]
    matches[-1] = matches[-1].where(UserVideoRental.amount_paid > 0)
    financial = or_(*(query.exists() for query in matches))
    if not await db.scalar(select(financial)):
        return
    tenant = str(user.client_id)
    days = settings.LEGAL_RETENTION_DAYS.get(tenant)
    if not days or not 1 <= days <= 36525:
        raise HTTPException(503, "Account removal needs a configured retention policy. Please contact support.")
    fields = ["email", "full_name", "billing_line1", "billing_line2", "billing_city", "billing_state", "billing_country", "billing_postal_code"]
    if tenant in settings.LEGAL_ARCHIVE_PHONE_TENANTS and user.is_phone_verified:
        fields.append("phone")
    reference = uuid.uuid4()
    data = {"binding": [tenant, str(user.id), str(reference)],
            "identity": {field: getattr(user, field) for field in fields if getattr(user, field)}}
    record = LegalArchive(id=reference, client_id=user.client_id, user_id=user.id, deleted_at=now,
                          expires_at=now + timedelta(days=days), ciphertext=_cipher().encrypt(json.dumps(data).encode()).decode())
    db.add(record)
    audit(db, record, actor_id, "created", "Viewer removal" if actor_id == user.id else "Tenant administrator removal")
    await db.flush()


async def erase_viewer(db: AsyncSession, user: EndUser, actor_id: uuid.UUID) -> None:
    client_id, user_id = user.client_id, user.id
    now = datetime.now(timezone.utc)
    await _archive_financial_identity(db, user, actor_id, now)
    subscriptions = update(UserSubscription).where(
        UserSubscription.client_id == client_id, UserSubscription.user_id == user_id,
    )
    await db.execute(subscriptions.where(UserSubscription.status.in_([
        SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL, SubscriptionStatus.PAST_DUE,
        SubscriptionStatus.PAUSED, SubscriptionStatus.GRACE_PERIOD,
    ])).values(status=SubscriptionStatus.CANCELLED, cancelled_at=now.isoformat(), auto_renew=False, grace_period_ends_at=None))
    await db.execute(subscriptions.where(UserSubscription.auto_renew.is_(True)).values(auto_renew=False))
    for model in (UserWatchlist, UserNotification, PlaybackAnalyticsSession):
        await db.execute(delete(model).where(model.client_id == client_id, model.user_id == user_id))
    await db.execute(delete(SupportTicket).where(SupportTicket.client_id == client_id, SupportTicket.raised_by == user_id))
    await db.execute(delete(PasswordResetToken).where(
        PasswordResetToken.user_type == ResetUserType.END_USER, PasswordResetToken.user_id == user_id,
    ))
    user.deleted_at = now
    user.is_active = False
    user.hashed_password = hash_password(secrets.token_urlsafe(32))
    user.email = f"deleted-{uuid.uuid4().hex}@example.com"
    user.full_name = "Deleted account"
    user.phone = None
    user.is_phone_verified = user.is_email_verified = False
    user.email_verification_otp_hash = None
    user.email_verification_otp_expires_at = None
    user.email_verification_otp_attempts = 0
    user.avatar_asset_id = user.avatar_url = user.country = None
    user.billing_line1 = user.billing_line2 = None
    user.billing_city = user.billing_state = None
    user.billing_postal_code = user.billing_country = None
    user.stripe_customer_id = user.paypal_vault_id = None
    await db.flush()


async def purge_expired_archives() -> None:
    from app.core.database import AsyncSessionLocal

    async with AsyncSessionLocal.begin() as db:
        records = await db.scalars(select(LegalArchive).where(
            LegalArchive.expires_at <= datetime.now(timezone.utc), LegalArchive.legal_hold.is_(False),
        ).order_by(LegalArchive.expires_at).limit(500).with_for_update(skip_locked=True))
        for record in records:
            audit(db, record, None, "purged", "Retention expired")
            await db.delete(record)