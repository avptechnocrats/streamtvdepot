import asyncio
import uuid
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import ipaddress
import json
import logging
import re
import secrets
from urllib.parse import urlencode, urlsplit, urlunsplit

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
import httpx
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.core.config import settings
from app.core.signup_protection import (
    SignupProtectionUnavailable,
    SignupVerificationError,
    create_signup_challenge,
    verify_signup_challenge,
)
from app.core.database import get_db
from app.core.dependencies import get_current_end_user
from app.core.email_templates import generate_professional_email_html, generate_sign_in_code_email_html
from app.core.end_user_avatar import load_avatar_asset_map, resolve_avatar_asset, serialize_end_user
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    decrypt_secret,
    hash_password,
    password_session_version,
    session_version_matches,
    allow_password_reset_request,
    verify_password,
)
from app.core.sms import phone_rate_limit as _phone_rate_limit, send_sms_otp
from app.core.storage import get_s3_client
from app.core.system_mail import get_client_footer_text, get_client_logo_url, send_system_email
from app.models.auth.password_reset import PasswordResetToken, ResetUserType
from app.models.client.content import MediaAsset
from app.core.legal_archive import erase_viewer
from app.models.client.subscription import SubscriptionStatus, UserSubscription
from app.models.client.user import EndUser
from app.models.superadmin.client import Client
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginChallengeResponse,
    LoginChallengeVerifyRequest,
    PhoneOtpRequest,
    PhoneOtpVerifyRequest,
    PhoneVerificationStartRequest,
    PhoneChallenge,
    PhoneVerificationResponse,
    PhoneVerificationConfirmRequest,
    RefreshRequest,
    RemoveAccountRequest,
    ResendVerificationRequest,
    ResendVerificationResponse,
    ResetPasswordRequest,
    TokenResponse,
    UserLoginRequest,
    UserSignupRequest,
    UserSignupResponse,
    VerifyEmailRequest,
    VerifyEmailResponse,
)
from app.schemas.client.user import EndUserOut, EndUserUpdate

router = APIRouter()

_MAX_AVATAR_FILE_SIZE = 5 * 1024 * 1024
_ALLOWED_AVATAR_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
_AVATAR_UPLOAD_EXPIRY_SECONDS = 15 * 60
_AVATAR_EXTENSIONS_BY_TYPE = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}
_DEFAULT_COUNTRY = "US"
_OTP_EXPIRY_MINUTES = 15
_MAX_OTP_ATTEMPTS = 5
logger = logging.getLogger(__name__)


async def _phone_login_client(db: AsyncSession, slug: str) -> Client | None:
    result = await db.execute(select(Client).where(Client.slug == slug, Client.is_active.is_(True)))
    return result.scalar_one_or_none()


async def _phone_login_user(db: AsyncSession, client: Client, phone: str) -> EndUser | None:
    result = await db.execute(select(EndUser).where(
        EndUser.client_id == client.id,
        EndUser.is_phone_verified.is_(True),
        func.regexp_replace(EndUser.phone, r"[^0-9]", "", "g") == phone[1:],
    ))
    users = result.scalars().all()
    if len(users) != 1 or not users[0].is_active or not users[0].is_email_verified or not users[0].is_phone_verified:
        return None
    return users[0]


async def _phone_available_for_user(db: AsyncSession, user: EndUser, phone: str) -> bool:
    result = await db.execute(select(EndUser.id).where(
        EndUser.client_id == user.client_id,
        EndUser.id != user.id,
        EndUser.is_phone_verified.is_(True),
        func.regexp_replace(EndUser.phone, r"[^0-9]", "", "g") == phone[1:],
    ).limit(1))
    return result.scalar_one_or_none() is None


def _sms_settings(client: Client) -> tuple[str, str, str, str] | None:
    config = (client.site_config or {}).get("sms") or {}
    if not config.get("enabled"):
        return None
    provider = config.get("provider", "twilio")
    if provider == "msg91":
        token = config.get("msg91_auth_key_encrypted")
        template_id = config.get("msg91_template_id") or ""
        if not token or not template_id:
            return None
        try:
            return provider, "", decrypt_secret(token), template_id
        except RuntimeError:
            logger.exception("Unable to decrypt SMS credentials for tenant %s", client.id)
            return None
    if provider != "twilio":
        return None
    account_sid = config.get("account_sid") or ""
    service_sid = config.get("verify_service_sid") or ""
    token = config.get("auth_token_encrypted")
    if not token or not re.fullmatch(r"AC[0-9a-fA-F]{32}", account_sid) or not re.fullmatch(r"VA[0-9a-fA-F]{32}", service_sid):
        return None
    try:
        return provider, account_sid, decrypt_secret(token), service_sid
    except RuntimeError:
        logger.exception("Unable to decrypt SMS credentials for tenant %s", client.id)
        return None


def _sms_settings_match_pending(credentials: tuple[str, str, str, str] | None, pending: dict) -> bool:
    return bool(credentials and credentials[0] == pending.get("provider", "twilio") and credentials[1] == pending.get("account_sid") and credentials[3] == pending.get("service_sid"))


def _login_identifier_key(client_id: uuid.UUID, identifier: str) -> str:
    digest = hmac.new(settings.SECRET_KEY.encode(), identifier.lower().encode(), hashlib.sha256).hexdigest()
    return f"login-2fa:{client_id}:{digest}"


def _login_email_hash(challenge_id: str, otp: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), f"login-2fa:{challenge_id}:{otp}".encode(), hashlib.sha256).hexdigest()


def _login_phone(user: EndUser) -> str | None:
    if not user.phone:
        return None
    phone = re.sub(r"[\s()-]", "", user.phone.strip())
    return phone if re.fullmatch(r"\+[1-9][0-9]{6,14}", phone) else None


async def _start_login_challenge(db: AsyncSession, cache: Redis, client: Client, user: EndUser | None, identifier: str, *, phone_login: bool) -> LoginChallengeResponse:
    if phone_login and not _sms_settings(client):
        raise HTTPException(status_code=503, detail="Phone sign-in is unavailable.")
    key = _login_identifier_key(client.id, identifier)
    if not await _phone_rate_limit(cache, f"{key}:send", 3, 600) or not await _phone_rate_limit(cache, f"login-2fa:{client.id}:send", settings.LOGIN_2FA_TENANT_SEND_LIMIT_PER_HOUR, 3600):
        raise HTTPException(status_code=429, detail="Too many requests. Please try again later.")

    challenge_id = secrets.token_urlsafe(32)
    message = (
        "If the account is eligible, a verification code will be sent. If the number is not verified, sign in with email and verify it in your account."
        if phone_login else
        "If the account is eligible, a verification code will be sent. If it does not arrive, try again or contact support."
    )
    if not user:
        return LoginChallengeResponse(challenge_id=challenge_id, phone_required=phone_login, message=message)

    account_key = _login_identifier_key(client.id, f"user:{user.id}")
    if not await _phone_rate_limit(cache, f"{account_key}:send", 3, 600):
        raise HTTPException(status_code=429, detail="Too many requests. Please try again later.")
    sms_enabled = bool(((client.site_config or {}).get("sms") or {}).get("enabled"))
    phone_required = bool(user.phone and user.is_phone_verified and sms_enabled)
    if phone_login and not phone_required:
        raise HTTPException(status_code=403, detail="Phone number is not verified or unavailable. Sign in with email and verify it in your account.")
    phone = _login_phone(user) if phone_required else None
    credentials = _sms_settings(client) if phone_required else None
    if phone_required and (not phone or not credentials):
        phone = None
        credentials = None

    lock_key = None
    lock_token = None
    if phone and credentials:
        digest = hmac.new(settings.SECRET_KEY.encode(), f"{credentials[0]}:{credentials[1]}:{credentials[3]}:{phone}".encode(), hashlib.sha256).hexdigest()
        lock_key = f"login-2fa:sms-lock:{digest}"
        lock_token = secrets.token_urlsafe(24)
        if not await cache.set(lock_key, lock_token, ex=90, nx=True):
            raise HTTPException(status_code=429, detail="A verification request is already in progress.")
    try:
        return await _deliver_login_challenge(db, cache, client, user, account_key, challenge_id, message, phone, credentials, phone_required, phone_login)
    finally:
        if lock_key and lock_token:
            await cache.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end; return 0", 1, lock_key, lock_token)


async def _deliver_login_challenge(db: AsyncSession, cache: Redis, client: Client, user: EndUser, key: str, challenge_id: str, message: str, phone: str | None, credentials: tuple[str, str, str, str] | None, phone_required: bool, phone_login: bool) -> LoginChallengeResponse:
    otp = f"{secrets.randbelow(1_000_000):06d}"
    sms_sent = False
    if phone and credentials:
        try:
            await send_sms_otp(credentials, phone, otp)
            sms_sent = True
        except httpx.HTTPStatusError as error:
            logger.warning("%s login verification request failed for tenant %s with status %s", credentials[0], client.id, error.response.status_code)
        except (httpx.HTTPError, ValueError) as error:
            logger.warning("%s login verification request failed for tenant %s: %s", credentials[0], client.id, type(error).__name__)

    company_name = str((client.site_config or {}).get("site_title") or client.name or client.slug or "StreamTVDepot")
    recipient_name = user.full_name or "there"
    body_text = (
        f"Hi {recipient_name},\n\nUse this code to sign in to {company_name}: {otp}\n\n"
        "This code expires in 10 minutes. Do not share it with anyone.\n\n"
        "If you did not request this code, you can safely ignore this email."
    )
    try:
        logo_url = await get_client_logo_url(db, client.id)
        footer_text = await get_client_footer_text(client.site_config or {})
        sent = await asyncio.wait_for(send_system_email(
            db, event_key="end_user_login_otp", to_email=user.email, to_name=user.full_name,
            subject="Your sign-in verification code",
            body_text=body_text,
            body_html=generate_sign_in_code_email_html(company_name, recipient_name, otp, logo_url, footer_text),
            client_id=client.id,
        ), timeout=30)
    except TimeoutError:
        logger.warning("Login verification email timed out for tenant %s", client.id)
        sent = False
    if not sent and not sms_sent:
        if phone_login:
            return LoginChallengeResponse(challenge_id=challenge_id, phone_required=True, message=message)
        raise HTTPException(status_code=503, detail="Verification is temporarily unavailable. Contact support.")

    if not phone_login:
        destination = "your email and phone" if sent and sms_sent else "your email" if sent else "your phone"
        message = f"We sent a verification code to {destination}. Enter the code below to sign in."

    challenge = {
        "user_id": str(user.id), "email": user.email, "phone": user.phone,
        "phone_required": phone_required, "phone_login": phone_login, "identifier_key": key,
        "otp_hash": _login_email_hash(challenge_id, otp),
        "password_hash": hmac.new(settings.SECRET_KEY.encode(), user.hashed_password.encode(), hashlib.sha256).hexdigest(),
    }
    if not await cache.set(f"login-2fa:{client.id}:challenge:{challenge_id}", json.dumps(challenge), ex=600, nx=True):
        raise HTTPException(status_code=503, detail="Verification is temporarily unavailable.")
    return LoginChallengeResponse(challenge_id=challenge_id, phone_required=phone_required, message=message)


def _valid_country_code(value: str | None) -> str | None:
    country = (value or "").strip().upper()
    return country if re.fullmatch(r"[A-Z]{2}", country) and country not in {"T1", "XX"} else None


def _request_ip(request: Request) -> str | None:
    for header in ("cf-connecting-ip", "x-forwarded-for", "x-real-ip"):
        value = request.headers.get(header, "").split(",", 1)[0].strip()
        try:
            if value and not ipaddress.ip_address(value).is_private:
                return value
        except ValueError:
            continue
    return None


async def _detect_country(request: Request) -> str:
    for header in ("cf-ipcountry", "x-vercel-ip-country", "x-country-code"):
        country = _valid_country_code(request.headers.get(header))
        if country:
            return country

    client_ip = _request_ip(request)
    if not client_ip:
        return _DEFAULT_COUNTRY

    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            response = await client.get(f"https://ipapi.co/{client_ip}/country/")
            country = _valid_country_code(response.text) if response.is_success else None
            if country:
                return country

            response = await client.get(f"https://ipwho.is/{client_ip}")
        if response.is_success:
            country = _valid_country_code(response.json().get("country_code"))
            if country:
                return country
    except httpx.HTTPError:
        pass

    return _DEFAULT_COUNTRY


def _otp_hash(user: EndUser, otp: str) -> str:
    return hashlib.sha256(f"{user.id}:{otp}:{settings.SECRET_KEY}".encode()).hexdigest()


def _otp_is_current(user: EndUser) -> bool:
    expires_at = user.email_verification_otp_expires_at
    if not user.email_verification_otp_hash or not expires_at:
        return False
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    return expires_at > datetime.now(timezone.utc)


def _subscription_is_current(subscription: UserSubscription) -> bool:
    now = datetime.now(timezone.utc)
    if subscription.status == SubscriptionStatus.PAST_DUE:
        return False
    if not subscription.expires_at:
        return True
    try:
        expires_at = datetime.fromisoformat(subscription.expires_at.replace("Z", "+00:00"))
    except ValueError:
        return False
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    return expires_at > now


def _requires_subscription_redirect(subscriptions: list[UserSubscription] | tuple[UserSubscription, ...]) -> bool:
    return not any(_subscription_is_current(subscription) for subscription in subscriptions)


async def _send_end_user_verification_email(
    db: AsyncSession,
    user: EndUser,
    client: Client,
) -> bool:
    otp = f"{secrets.randbelow(1_000_000):06d}"
    user.email_verification_otp_hash = _otp_hash(user, otp)
    user.email_verification_otp_expires_at = datetime.now(timezone.utc) + timedelta(minutes=_OTP_EXPIRY_MINUTES)
    user.email_verification_otp_attempts = 0
    await db.flush()

    cfg = dict(client.site_config) if client.site_config else {}
    logo_url = await get_client_logo_url(db, client.id)
    company_name = cfg.get("site_title") or client.slug or "StreamTVDepot"
    footer_text = await get_client_footer_text(cfg)

    body_text = (
        f"Hi {user.full_name},\n\n"
        f"Welcome to {company_name}! Please confirm your email address to activate your account.\n\n"
        f"Your verification code: {otp}\n\n"
        f"This code expires in {_OTP_EXPIRY_MINUTES} minutes.\n"
        "If you did not create this account, you can ignore this email.\n\n"
        "Regards,\nStreamTVDepot Team"
    )

    return await send_system_email(
        db,
        event_key="end_user_verify_email",
        to_email=user.email,
        to_name=user.full_name,
        subject=f"Welcome to {company_name} - verify your email",
        body_text=body_text,
        body_html=generate_professional_email_html(
            subject=f"Welcome to {company_name} - verify your email",
            body_text=body_text,
            logo_url=logo_url,
            company_name=company_name,
            footer_text=footer_text,
        ),
        client_id=client.id,
    )


def _avatar_extension(content_type: str) -> str:
    return _AVATAR_EXTENSIONS_BY_TYPE.get(content_type, "jpg")


def _sanitize_avatar_filename(filename: str, ext: str) -> str:
    basename = (filename or "avatar").split("/")[-1].split("\\")[-1].strip()
    stem = basename.rsplit(".", 1)[0] if "." in basename else basename
    safe_stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._") or "avatar"
    return f"{safe_stem}.{ext}"


class AvatarUploadPresignRequest(BaseModel):
    filename: str
    content_type: str
    file_size: int


class AvatarUploadPresignResponse(BaseModel):
    upload_url: str
    s3_key: str
    expires_at: datetime


class AvatarUploadConfirmRequest(BaseModel):
    s3_key: str
    original_filename: str
    content_type: str
    file_size: int | None = None


class AvatarUploadConfirmResponse(BaseModel):
    avatar_asset_id: uuid.UUID
    avatar_url: str | None


@router.get("/signup-challenge")
async def signup_challenge(client_slug: str, response: Response, db: AsyncSession = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store, private"
    client_result = await db.execute(select(Client).where(Client.slug == client_slug, Client.is_active.is_(True)))
    client = client_result.scalar_one_or_none()
    if not client:
        raise HTTPException(status_code=404, detail="Platform not found")
    try:
        return create_signup_challenge(str(client.id), settings.ALTCHA_HMAC_KEY or settings.SECRET_KEY)
    except SignupProtectionUnavailable:
        raise HTTPException(status_code=503, detail="Signup verification is temporarily unavailable")


@router.post(
    "/signup",
    response_model=UserSignupResponse,
    status_code=status.HTTP_201_CREATED,
    summary="End user self-registration (tenant-scoped)",
)
async def end_user_signup(
    payload: UserSignupRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    if payload.website:
        raise HTTPException(status_code=400, detail="Unable to verify signup. Please try again.")
    client_result = await db.execute(select(Client).where(Client.slug == payload.client_slug))
    client = client_result.scalar_one_or_none()
    if not client or not client.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Platform not found")

    is_native_mobile = request.headers.get("x-client-platform", "").lower() == "mobile"
    if not is_native_mobile:
        if not payload.altcha:
            raise HTTPException(status_code=400, detail="Please complete verification before signing up.")
        try:
            await verify_signup_challenge(
                payload.altcha,
                str(client.id),
                settings.ALTCHA_HMAC_KEY or settings.SECRET_KEY,
                settings.REDIS_URL,
            )
        except SignupVerificationError:
            raise HTTPException(status_code=400, detail="Verification expired or is invalid. Please verify again.")
        except SignupProtectionUnavailable:
            raise HTTPException(status_code=503, detail="Signup verification is temporarily unavailable. Please try again.")

    existing = await db.execute(
        select(EndUser).where(EndUser.client_id == client.id, EndUser.email == payload.email)
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")

    user = EndUser(
        client_id=client.id,
        email=payload.email,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name,
        phone=payload.phone,
        country=await _detect_country(request),
        is_active=False,
        is_email_verified=False,
    )
    db.add(user)
    await db.flush()
    await db.refresh(user)

    verification_email_sent = await _send_end_user_verification_email(db, user, client)

    return UserSignupResponse(
        verification_required=True,
        verification_email_sent=verification_email_sent,
        email=user.email,
        message=(
            f"Account created. We sent a verification code to {user.email}."
            if verification_email_sent
            else "Account created, but the verification code could not be sent. Use resend to try again."
        ),
    )


@router.post(
    "/verify-email",
    response_model=VerifyEmailResponse,
    summary="Verify an end user's email address using the emailed OTP",
)
async def end_user_verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    client_result = await db.execute(select(Client).where(Client.slug == payload.client_slug))
    client = client_result.scalar_one_or_none()
    if not client or not client.is_active:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid OTP. Please try again.")

    result = await db.execute(
        select(EndUser)
        .where(EndUser.client_id == client.id, EndUser.email == payload.email)
        .with_for_update()
    )
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid OTP. Please try again.")

    if user.is_email_verified:
        return VerifyEmailResponse(verified=True, message="Email already verified. You can sign in.")

    if not _otp_is_current(user):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Verification code expired. Request a new code.")

    if user.email_verification_otp_attempts >= _MAX_OTP_ATTEMPTS:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many attempts. Request a new code.")

    if not secrets.compare_digest(user.email_verification_otp_hash, _otp_hash(user, payload.otp)):
        user.email_verification_otp_attempts += 1
        await db.commit()
        detail = (
            "Too many attempts. Request a new code."
            if user.email_verification_otp_attempts >= _MAX_OTP_ATTEMPTS
            else "Invalid verification code. Please try again."
        )
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)

    user.is_email_verified = True
    user.is_active = True
    user.email_verification_otp_hash = None
    user.email_verification_otp_expires_at = None
    user.email_verification_otp_attempts = 0
    await db.flush()

    return VerifyEmailResponse(verified=True, message="Email verified successfully. You can now sign in.")


@router.post(
    "/resend-verification",
    response_model=ResendVerificationResponse,
    summary="Resend the end-user verification email",
)
async def end_user_resend_verification(
    payload: ResendVerificationRequest,
    db: AsyncSession = Depends(get_db),
):
    generic = ResendVerificationResponse(
        message="If that account exists and is unverified, a verification email has been sent.",
    )

    client_result = await db.execute(select(Client).where(Client.slug == payload.client_slug))
    client = client_result.scalar_one_or_none()
    if not client or not client.is_active:
        return generic

    result = await db.execute(
        select(EndUser)
        .where(EndUser.client_id == client.id, EndUser.email == payload.email)
        .with_for_update()
    )
    user = result.scalar_one_or_none()
    if not user or user.is_email_verified:
        return generic

    previous_hash = user.email_verification_otp_hash
    previous_expiry = user.email_verification_otp_expires_at
    previous_attempts = user.email_verification_otp_attempts
    sent = await _send_end_user_verification_email(db, user, client)
    if not sent:
        user.email_verification_otp_hash = previous_hash
        user.email_verification_otp_expires_at = previous_expiry
        user.email_verification_otp_attempts = previous_attempts
        await db.commit()
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Could not send the verification email. Please try again.")
    return generic


@router.post("/login", response_model=LoginChallengeResponse, summary="Begin end user login (tenant-scoped)")
async def end_user_login(payload: UserLoginRequest, db: AsyncSession = Depends(get_db)):
    client_result = await db.execute(select(Client).where(Client.slug == payload.client_slug))
    client = client_result.scalar_one_or_none()
    if not client or not client.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Platform not found")

    identifier = str(payload.email or payload.phone)
    try:
        async with Redis.from_url(settings.REDIS_URL, socket_connect_timeout=2, socket_timeout=2, decode_responses=True) as cache:
            if not await _phone_rate_limit(cache, f"{_login_identifier_key(client.id, identifier)}:password", 10, 600):
                raise HTTPException(status_code=429, detail="Too many attempts. Please try again later.")
    except (RedisError, OSError):
        raise HTTPException(status_code=503, detail="Verification is temporarily unavailable.")

    if payload.email:
        result = await db.execute(
            select(EndUser).where(EndUser.client_id == client.id, EndUser.email == payload.email)
        )
        user = result.scalar_one_or_none()
    else:
        result = await db.execute(
            select(EndUser).where(EndUser.client_id == client.id, EndUser.phone == payload.phone)
        )
        users = result.scalars().all()
        if len(users) > 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Multiple accounts use this phone number. Please sign in with email.",
            )
        user = users[0] if users else None

    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    if not user.is_email_verified:
        detail = (
            "Email not verified. Enter the verification code sent to your email."
            if _otp_is_current(user)
            else "Email not verified. Request a new verification code."
        )
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account disabled")

    try:
        async with Redis.from_url(settings.REDIS_URL, socket_connect_timeout=2, socket_timeout=2, decode_responses=True) as cache:
            return await _start_login_challenge(db, cache, client, user, identifier, phone_login=bool(payload.phone))
    except (RedisError, OSError):
        raise HTTPException(status_code=503, detail="Verification is temporarily unavailable.")


async def _end_user_tokens(db: AsyncSession, client: Client, user: EndUser) -> TokenResponse:
    subscriptions = await db.execute(
        select(UserSubscription).where(
            UserSubscription.client_id == client.id,
            UserSubscription.user_id == user.id,
            UserSubscription.status.in_([
                SubscriptionStatus.ACTIVE,
                SubscriptionStatus.TRIAL,
                SubscriptionStatus.PAST_DUE,
            ]),
        )
    )
    user_subscriptions = list(subscriptions.scalars())
    requires_subscription = _requires_subscription_redirect(user_subscriptions)

    token_data = {"role": "end_user", "client_id": str(client.id), "country": user.country, "email": user.email, "full_name": user.full_name or "", "session_version": password_session_version(user.hashed_password)}
    return TokenResponse(
        access_token=create_access_token(str(user.id), token_data),
        refresh_token=create_refresh_token(
            str(user.id),
            token_data,
            expires_in_days=settings.END_USER_REFRESH_TOKEN_EXPIRE_DAYS,
        ),
        requires_subscription=requires_subscription,
    )


@router.post("/phone-otp/send", response_model=LoginChallengeResponse)
async def send_phone_login_otp(payload: PhoneOtpRequest, db: AsyncSession = Depends(get_db)):
    client = await _phone_login_client(db, payload.client_slug)
    if not client:
        return LoginChallengeResponse(challenge_id=secrets.token_urlsafe(32), phone_required=True, message="If the account is eligible, a verification code will be sent. If the number is not verified, sign in with email and verify it in your account.")
    if not _sms_settings(client):
        raise HTTPException(status_code=503, detail="Phone sign-in is unavailable.")
    try:
        async with Redis.from_url(settings.REDIS_URL, socket_connect_timeout=2, socket_timeout=2, decode_responses=True) as cache:
            lookup_key = _login_identifier_key(client.id, payload.phone)
            if not await _phone_rate_limit(cache, f"{lookup_key}:lookup", 10, 600) or not await _phone_rate_limit(cache, f"login-2fa:{client.id}:lookup", settings.LOGIN_2FA_TENANT_SEND_LIMIT_PER_HOUR * 2, 3600):
                raise HTTPException(status_code=429, detail="Too many requests. Please try again later.")
            user = await _phone_login_user(db, client, payload.phone)
            return await _start_login_challenge(db, cache, client, user, payload.phone, phone_login=True)
    except (RedisError, OSError):
        raise HTTPException(status_code=503, detail="Phone sign-in is temporarily unavailable.")


@router.post("/phone-otp/verify", status_code=410)
async def verify_phone_login_otp(payload: PhoneOtpVerifyRequest, db: AsyncSession = Depends(get_db)):
    raise HTTPException(status_code=410, detail="Start sign-in again to verify all required codes.")


def _phone_code_hash(challenge_id: str, otp: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), f"phone-change:{challenge_id}:{otp}".encode(), hashlib.sha256).hexdigest()


async def _issue_phone_code(cache, key, client, credentials, pending, previous=None):
    current = pending["current_required"]
    destination = pending["original"] if current else pending["phone"]
    if not await cache.set(f"{key}:cooldown:{current}", "1", nx=True, ex=60):
        raise HTTPException(status_code=429, detail="Wait 60 seconds before requesting another code.")
    if (not await _phone_rate_limit(cache, f"{key}:send:{current}", 3, 600)
            or not await _phone_rate_limit(cache, f"{_login_identifier_key(client.id, destination)}:enroll", 5, 900)
            or not await _phone_rate_limit(cache, f"login-2fa:{client.id}:send", settings.LOGIN_2FA_TENANT_SEND_LIMIT_PER_HOUR, 3600)):
        raise HTTPException(status_code=429, detail="Too many requests. Please try again later.")
    challenge_id = secrets.token_urlsafe(32)
    otp = f"{secrets.randbelow(1_000_000):06d}"
    pending.update(challenge_id=challenge_id, digest=_phone_code_hash(challenge_id, otp))
    try:
        await send_sms_otp(credentials, destination, otp)
    except (httpx.HTTPError, ValueError):
        raise HTTPException(status_code=503, detail="Could not send the verification code. Please try again.")
    raw = json.dumps(pending)
    if previous is None:
        await cache.set(f"{key}:pending", raw, ex=300)
    elif not await cache.eval(
        "if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end; redis.call('SET', KEYS[1], ARGV[2], 'EX', 300); return 1",
        1, f"{key}:pending", previous, raw,
    ):
        raise HTTPException(status_code=409, detail="Verification expired. Start again.")
    label = "current" if current else "requested"
    return PhoneVerificationResponse(challenge_id=challenge_id, current_required=current,
        message=f"Enter the code sent to your {label} number ending in {destination[-4:]}. It expires in 5 minutes.")


@router.post("/account/phone-verification/send", response_model=PhoneVerificationResponse)
async def send_phone_verification(
    payload: PhoneVerificationStartRequest,
    db: AsyncSession = Depends(get_db),
    current_user: EndUser = Depends(get_current_end_user),
):
    phone = payload.phone
    original = _login_phone(current_user)
    if current_user.is_phone_verified and not original:
        raise HTTPException(status_code=409, detail="Contact support to recover your current number.")
    if current_user.is_phone_verified and original == phone:
        raise HTTPException(status_code=409, detail="This phone number is already verified.")
    client_result = await db.execute(select(Client).where(Client.id == current_user.client_id, Client.is_active.is_(True)))
    client = client_result.scalar_one_or_none()
    credentials = _sms_settings(client) if client else None
    if not credentials:
        raise HTTPException(status_code=503, detail="Phone verification is unavailable.")
    key = f"phone-enrollment:{current_user.client_id}:{current_user.id}"
    try:
        async with Redis.from_url(settings.REDIS_URL, socket_connect_timeout=2, socket_timeout=2, decode_responses=True) as cache:
            if not await _phone_rate_limit(cache, f"{key}:password", 10, 600):
                raise HTTPException(status_code=429, detail="Too many attempts. Please try again later.")
            if not verify_password(payload.password, current_user.hashed_password):
                raise HTTPException(status_code=400, detail="Incorrect password.")
            if not await _phone_available_for_user(db, current_user, phone):
                raise HTTPException(status_code=409, detail="This phone number is already associated with another account. Contact support.")
            pending = {"phone": phone, "provider": credentials[0], "account_sid": credentials[1], "service_sid": credentials[3],
                       "original": original, "verified": bool(current_user.is_phone_verified), "current_required": bool(current_user.is_phone_verified),
                       "password_hash": hmac.new(settings.SECRET_KEY.encode(), current_user.hashed_password.encode(), hashlib.sha256).hexdigest()}
            return await _issue_phone_code(cache, key, client, credentials, pending)
    except (RedisError, OSError):
        raise HTTPException(status_code=503, detail="Phone verification is temporarily unavailable.")


@router.post("/account/phone-verification/resend", response_model=PhoneVerificationResponse)
async def resend_phone_verification(
    payload: PhoneChallenge,
    db: AsyncSession = Depends(get_db),
    current_user: EndUser = Depends(get_current_end_user),
):
    return await _check_phone_challenge(payload, db, current_user)


@router.post("/account/phone-verification/confirm", response_model=PhoneVerificationResponse | EndUserOut)
async def confirm_phone_verification(
    payload: PhoneVerificationConfirmRequest,
    db: AsyncSession = Depends(get_db),
    current_user: EndUser = Depends(get_current_end_user),
):
    return await _check_phone_challenge(payload, db, current_user)


async def _check_phone_challenge(payload: PhoneChallenge, db: AsyncSession, current_user: EndUser):
    invalid = HTTPException(status_code=400, detail="Invalid or expired verification code.")
    key = f"phone-enrollment:{current_user.client_id}:{current_user.id}"
    try:
        async with Redis.from_url(settings.REDIS_URL, socket_connect_timeout=2, socket_timeout=2, decode_responses=True) as cache:
            raw = await cache.get(f"{key}:pending")
            if not raw:
                raise invalid
            pending = json.loads(raw)
            if pending.get("challenge_id") != payload.challenge_id:
                raise invalid
            confirming = isinstance(payload, PhoneVerificationConfirmRequest)
            if confirming:
                if not await _phone_rate_limit(cache, f"{key}:verify:{payload.challenge_id}", 5, 900) or not await _phone_rate_limit(cache, f"{key}:checks", 12, 900):
                    raise HTTPException(status_code=429, detail="Too many attempts. Please try again later.")
                if not secrets.compare_digest(pending["digest"], _phone_code_hash(payload.challenge_id, payload.otp)):
                    raise invalid
            final = confirming and not pending["current_required"]
            client_query = select(Client).where(Client.id == current_user.client_id)
            if final:
                client_query = client_query.with_for_update()
            locked_client = await db.execute(client_query.execution_options(populate_existing=True))
            client = locked_client.scalar_one_or_none()
            credentials = _sms_settings(client) if client and client.is_active else None
            if not _sms_settings_match_pending(credentials, pending):
                raise invalid
            user_query = select(EndUser).where(
                EndUser.id == current_user.id, EndUser.client_id == current_user.client_id,
            )
            if final:
                user_query = user_query.with_for_update()
            result = await db.execute(user_query.execution_options(populate_existing=True))
            user = result.scalar_one_or_none()
            if not user or not user.is_active or not user.is_email_verified or _login_phone(user) != pending["original"] or bool(user.is_phone_verified) != pending["verified"]:
                raise invalid
            password_hash = hmac.new(settings.SECRET_KEY.encode(), user.hashed_password.encode(), hashlib.sha256).hexdigest()
            if not secrets.compare_digest(password_hash, pending["password_hash"]) or not await _phone_available_for_user(db, user, pending["phone"]):
                raise invalid
            if not final:
                if confirming:
                    pending["current_required"] = False
                return await _issue_phone_code(cache, key, client, credentials, pending, raw)
            if not await cache.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end; return 0", 1, f"{key}:pending", raw):
                raise invalid
            user.phone = pending["phone"]
            user.is_phone_verified = True
            try:
                await db.flush()
                await db.refresh(user)
            except IntegrityError:
                raise HTTPException(status_code=409, detail="This phone number is already verified for another account.")
            subject = "Your account phone number was verified"
            body = f"The phone number ending in {user.phone[-4:]} is now verified on your account. If you did not make this change, contact support immediately."
            await send_system_email(db, event_key="end_user_phone_verified", to_email=user.email, to_name=user.full_name,
                subject=subject, body_text=body, body_html=f"<p>{body}</p>", client_id=user.client_id)
            asset_map = await load_avatar_asset_map(db, client_id=user.client_id, users=[user])
            return serialize_end_user(user, asset_map)
    except (RedisError, OSError):
        raise HTTPException(status_code=503, detail="Phone verification is temporarily unavailable.")


@router.post("/login/verify", response_model=TokenResponse)
async def verify_login_challenge(payload: LoginChallengeVerifyRequest, db: AsyncSession = Depends(get_db)):
    invalid = HTTPException(status_code=400, detail="Invalid or expired verification code.")
    client = await _phone_login_client(db, payload.client_slug)
    if not client:
        raise invalid
    cache_key = f"login-2fa:{client.id}:challenge:{payload.challenge_id}"
    try:
        async with Redis.from_url(settings.REDIS_URL, socket_connect_timeout=2, socket_timeout=2, decode_responses=True) as cache:
            raw = await cache.get(cache_key)
            if not raw:
                raise invalid
            if not await _phone_rate_limit(cache, f"{cache_key}:attempts", 5, 600):
                raise HTTPException(status_code=429, detail="Too many attempts. Please try again later.")
            challenge = json.loads(raw)
            if not await _phone_rate_limit(cache, f"{challenge['identifier_key']}:verify", 10, 600):
                raise HTTPException(status_code=429, detail="Too many attempts. Please try again later.")
            if not secrets.compare_digest(challenge.get("otp_hash", ""), _login_email_hash(payload.challenge_id, payload.otp)):
                raise invalid
            result = await db.execute(select(EndUser).where(EndUser.client_id == client.id, EndUser.id == uuid.UUID(challenge["user_id"])))
            user = result.scalar_one_or_none()
            if not user or not user.is_active or not user.is_email_verified or user.email != challenge["email"] or user.phone != challenge["phone"]:
                raise invalid
            password_hash = hmac.new(settings.SECRET_KEY.encode(), user.hashed_password.encode(), hashlib.sha256).hexdigest()
            sms_enabled = bool(((client.site_config or {}).get("sms") or {}).get("enabled"))
            if not secrets.compare_digest(challenge["password_hash"], password_hash) or bool(user.phone and user.is_phone_verified and sms_enabled) != challenge["phone_required"]:
                raise invalid
            if await cache.getdel(cache_key) != raw:
                raise invalid
            locked_client = await db.execute(
                select(Client).where(Client.id == client.id).with_for_update().execution_options(populate_existing=True)
            )
            client = locked_client.scalar_one_or_none()
            if not client:
                raise invalid
            locked_user = await db.execute(
                select(EndUser).where(EndUser.client_id == client.id, EndUser.id == uuid.UUID(challenge["user_id"]))
                .with_for_update().execution_options(populate_existing=True)
            )
            user = locked_user.scalar_one_or_none()
            if not user:
                raise invalid
            sms_enabled = bool(((client.site_config or {}).get("sms") or {}).get("enabled"))
            if not client.is_active or not user.is_active or not user.is_email_verified or user.email != challenge["email"] or user.phone != challenge["phone"] or bool(user.phone and user.is_phone_verified and sms_enabled) != challenge["phone_required"] or not secrets.compare_digest(challenge["password_hash"], hmac.new(settings.SECRET_KEY.encode(), user.hashed_password.encode(), hashlib.sha256).hexdigest()):
                raise invalid
            if challenge["phone_login"]:
                current_user = await _phone_login_user(db, client, _login_phone(user) or "")
                if not current_user or current_user.id != user.id:
                    raise invalid
            return await _end_user_tokens(db, client, user)
    except (RedisError, OSError):
        raise HTTPException(status_code=503, detail="Phone sign-in is temporarily unavailable.")


@router.post("/refresh", response_model=TokenResponse, summary="End user token refresh")
async def end_user_refresh(payload: RefreshRequest, db: AsyncSession = Depends(get_db)):
    data = decode_token(payload.refresh_token)
    if not data or data.get("type") != "refresh" or data.get("role") != "end_user":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    result = await db.execute(select(EndUser).where(EndUser.id == uuid.UUID(data["sub"])))
    user = result.scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    if not session_version_matches(data, user.hashed_password) or data.get("client_id") != str(user.client_id):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired")

    token_data = {"role": "end_user", "client_id": str(user.client_id), "country": user.country, "email": user.email, "full_name": user.full_name or "", "session_version": password_session_version(user.hashed_password)}
    return TokenResponse(
        access_token=create_access_token(str(user.id), token_data),
        refresh_token=create_refresh_token(
            str(user.id),
            token_data,
            expires_in_days=settings.END_USER_REFRESH_TOKEN_EXPIRE_DAYS,
        ),
    )


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT, summary="End user change password")
async def end_user_change_password(
    payload: ChangePasswordRequest,
    db: AsyncSession = Depends(get_db),
    current_user: EndUser = Depends(get_current_end_user),
):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect")
    current_user.hashed_password = hash_password(payload.new_password)
    await db.flush()

    client_result = await db.execute(select(Client).where(Client.id == current_user.client_id))
    client = client_result.scalar_one_or_none()

    cfg = dict(client.site_config) if client and client.site_config else {}
    logo_url = await get_client_logo_url(db, current_user.client_id)
    company_name = cfg.get("site_title") or (client.slug if client else "StreamTVDepot")
    footer_text = await get_client_footer_text(cfg)

    body_text = (
        f"Hi {current_user.full_name},\n\n"
        "This is to confirm that your account password was successfully changed.\n\n"
        "If you did not make this change, please contact support immediately.\n\n"
        "Regards,\nStreamTVDepot Team"
    )

    html_content = generate_professional_email_html(
        subject="Your account password has been changed",
        body_text=body_text,
        logo_url=logo_url,
        company_name=company_name,
        footer_text=footer_text,
    )

    await send_system_email(
        db,
        event_key="end_user_change_password",
        to_email=current_user.email,
        to_name=current_user.full_name,
        subject="Your account password has been changed",
        body_text=body_text,
        body_html=html_content,
        client_id=current_user.client_id,
    )


@router.post("/forgot-password", response_model=ForgotPasswordResponse, summary="End user forgot password")
async def end_user_forgot_password(
    payload: ForgotPasswordRequest,
    db: AsyncSession = Depends(get_db),
):
    generic = ForgotPasswordResponse(message="If that email exists, a reset link has been sent.", reset_token="")
    if not await allow_password_reset_request(str(payload.email)):
        return generic
    if not payload.client_slug:
        return generic
    client_result = await db.execute(select(Client).where(Client.slug == payload.client_slug, Client.is_active.is_(True)))
    client = client_result.scalar_one_or_none()
    if not client:
        return generic
    q = select(EndUser).where(EndUser.email == payload.email, EndUser.client_id == client.id)

    result = await db.execute(q)
    user = result.scalar_one_or_none()

    if not user or not user.is_active:
        return generic

    cfg = dict(client.site_config) if client and client.site_config else {}
    candidates = [cfg.get("site_url"), f"https://{client.domain}" if client.domain else None,
                  f"https://{client.slug}.{settings.PREVIEW_BASE_DOMAIN}" if settings.PREVIEW_BASE_DOMAIN else None]
    base_url = None
    for candidate in candidates:
        if not isinstance(candidate, str):
            continue
        parsed = urlsplit(candidate)
        allowed_scheme = parsed.scheme == "https" or (settings.APP_ENV == "development" and parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1", "::1"))
        if allowed_scheme and parsed.hostname and not parsed.username and not parsed.password:
            base_url = urlunsplit((parsed.scheme, parsed.netloc, parsed.path.rstrip("/"), "", ""))
            break
    if not base_url:
        logger.warning("No storefront URL configured for password reset for tenant %s", client.id)
        return generic

    reset = PasswordResetToken.make(ResetUserType.END_USER, user.id, user.hashed_password)
    db.add(reset)
    await db.flush()
    reset_url = f"{base_url}/reset-password?{urlencode({'token': reset.token})}"

    logo_url = await get_client_logo_url(db, user.client_id)
    company_name = cfg.get("site_title") or (client.slug if client else "StreamTVDepot")
    footer_text = await get_client_footer_text(cfg)

    body_text = (
        f"Hi {user.full_name},\n\n"
        "We received a password reset request for your account.\n"
        f"Reset your password: {reset_url}\n\n"
        "If you did not request this, please ignore this email."
    )

    html_content = generate_professional_email_html(
        subject="Password reset request",
        body_text=body_text,
        logo_url=logo_url,
        company_name=company_name,
        footer_text=footer_text,
        action_url=reset_url,
        action_label="Reset password",
    )

    await send_system_email(
        db,
        event_key="end_user_forgot_password",
        to_email=user.email,
        to_name=user.full_name,
        subject="Password reset request",
        body_text=body_text,
        body_html=html_content,
        client_id=user.client_id,
    )

    return generic


@router.post("/reset-password", status_code=status.HTTP_204_NO_CONTENT, summary="End user reset password using token")
async def end_user_reset_password(
    payload: ResetPasswordRequest,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(PasswordResetToken).where(
            PasswordResetToken.token == payload.token,
            PasswordResetToken.user_type == ResetUserType.END_USER,
        ).with_for_update()
    )
    reset = result.scalar_one_or_none()
    if not reset or not reset.is_valid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired token")

    user_result = await db.execute(select(EndUser).where(EndUser.id == reset.user_id).with_for_update())
    user = user_result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if not reset.matches_password(user.hashed_password):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired token")

    user.hashed_password = hash_password(payload.new_password)
    reset.is_used = True
    await db.flush()


@router.post("/account/avatar/presign", response_model=AvatarUploadPresignResponse, summary="Presign end-user avatar upload")
async def presign_avatar_upload(
    payload: AvatarUploadPresignRequest,
    current_user: EndUser = Depends(get_current_end_user),
):
    if payload.content_type not in _ALLOWED_AVATAR_TYPES:
        raise HTTPException(status_code=422, detail="Unsupported avatar image type")
    if payload.file_size <= 0 or payload.file_size > _MAX_AVATAR_FILE_SIZE:
        raise HTTPException(status_code=422, detail="Avatar image must be between 1 byte and 5 MB")

    if not settings.AWS_S3_BUCKET or not settings.AWS_ACCESS_KEY_ID or not settings.AWS_SECRET_ACCESS_KEY:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="S3 storage is not configured")

    ext = _avatar_extension(payload.content_type)
    s3_key = f"clients/{current_user.client_id}/avatars/{uuid.uuid4()}.{ext}"

    try:
        s3 = get_s3_client()
        upload_url = s3.generate_presigned_url(
            "put_object",
            Params={
                "Bucket": settings.AWS_S3_BUCKET,
                "Key": s3_key,
                "ContentType": payload.content_type,
            },
            ExpiresIn=_AVATAR_UPLOAD_EXPIRY_SECONDS,
        )
    except (BotoCoreError, ClientError) as exc:
        raise HTTPException(status_code=502, detail=f"S3 error: {exc}") from exc

    return AvatarUploadPresignResponse(
        upload_url=upload_url,
        s3_key=s3_key,
        expires_at=datetime.now(timezone.utc) + timedelta(seconds=_AVATAR_UPLOAD_EXPIRY_SECONDS),
    )


@router.post("/account/avatar/confirm", response_model=AvatarUploadConfirmResponse, summary="Confirm end-user avatar upload")
async def confirm_avatar_upload(
    payload: AvatarUploadConfirmRequest,
    db: AsyncSession = Depends(get_db),
    current_user: EndUser = Depends(get_current_end_user),
):
    expected_prefix = f"clients/{current_user.client_id}/avatars/"
    if not payload.s3_key.startswith(expected_prefix):
        raise HTTPException(status_code=403, detail="Invalid s3_key for this user")
    if payload.content_type not in _ALLOWED_AVATAR_TYPES:
        raise HTTPException(status_code=422, detail="Unsupported avatar image type")

    if not settings.AWS_S3_BUCKET or not settings.AWS_ACCESS_KEY_ID or not settings.AWS_SECRET_ACCESS_KEY:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="S3 storage is not configured")

    try:
        s3 = get_s3_client()
        head = s3.head_object(Bucket=settings.AWS_S3_BUCKET, Key=payload.s3_key)
    except ClientError as exc:
        code = str(exc.response.get("Error", {}).get("Code", ""))
        if code in {"404", "NoSuchKey", "NotFound"}:
            raise HTTPException(status_code=404, detail="Uploaded avatar file not found") from exc
        raise HTTPException(status_code=502, detail=f"S3 error: {exc}") from exc
    except BotoCoreError as exc:
        raise HTTPException(status_code=502, detail=f"S3 error: {exc}") from exc

    object_size = payload.file_size if payload.file_size is not None else head.get("ContentLength")
    if object_size and object_size > _MAX_AVATAR_FILE_SIZE:
        raise HTTPException(status_code=422, detail="Avatar image must be 5 MB or smaller")

    avatar_ext = _avatar_extension(payload.content_type)
    safe_original_filename = _sanitize_avatar_filename(payload.original_filename, avatar_ext)
    public_url = f"https://{settings.AWS_S3_BUCKET}.s3.{settings.AWS_REGION}.amazonaws.com/{payload.s3_key}"
    asset = MediaAsset(
        client_id=current_user.client_id,
        original_filename=safe_original_filename,
        s3_key=payload.s3_key,
        url=public_url,
        file_size=object_size,
        content_type=payload.content_type,
    )
    db.add(asset)
    await db.flush()

    current_user.avatar_asset_id = asset.id
    current_user.avatar_url = asset.url
    await db.flush()

    await db.refresh(current_user)
    asset_map = await load_avatar_asset_map(
        db,
        client_id=current_user.client_id,
        users=[current_user],
    )
    out = serialize_end_user(current_user, asset_map)

    return AvatarUploadConfirmResponse(
        avatar_asset_id=asset.id,
        avatar_url=out.avatar_url,
    )


@router.get("/account", response_model=EndUserOut, summary="Get current end-user profile")
async def get_my_profile(
    db: AsyncSession = Depends(get_db),
    current_user: EndUser = Depends(get_current_end_user),
):
    asset_map = await load_avatar_asset_map(
        db,
        client_id=current_user.client_id,
        users=[current_user],
    )
    return serialize_end_user(current_user, asset_map)


@router.delete("/account", status_code=status.HTTP_204_NO_CONTENT)
async def remove_my_account(
    payload: RemoveAccountRequest,
    db: AsyncSession = Depends(get_db),
    current_user: EndUser = Depends(get_current_end_user),
):
    client_id, user_id = current_user.client_id, current_user.id
    try:
        async with Redis.from_url(settings.REDIS_URL, socket_connect_timeout=2, socket_timeout=2, decode_responses=True) as cache:
            if not await _phone_rate_limit(cache, f"remove-account:{client_id}:{user_id}", 5, 900):
                raise HTTPException(status_code=429, detail="Too many attempts. Try again in 15 minutes.")
    except (RedisError, OSError):
        raise HTTPException(status_code=503, detail="Account removal is temporarily unavailable.")

    result = await db.execute(select(EndUser).where(
        EndUser.id == user_id, EndUser.client_id == client_id, EndUser.is_active.is_(True),
    ).with_for_update().execution_options(populate_existing=True))
    user = result.scalar_one_or_none()
    if not user or not verify_password(payload.current_password, user.hashed_password):
        raise HTTPException(status_code=403, detail="Current password is incorrect.")

    await erase_viewer(db, user, user_id)


@router.patch("/account", response_model=EndUserOut, summary="Update current end-user profile")
async def update_my_profile(
    payload: EndUserUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: EndUser = Depends(get_current_end_user),
):
    locked_user = await db.scalar(select(EndUser).where(
        EndUser.id == current_user.id, EndUser.client_id == current_user.client_id,
        EndUser.is_active.is_(True), EndUser.deleted_at.is_(None),
    ).with_for_update().execution_options(populate_existing=True))
    if locked_user is None:
        raise HTTPException(status_code=403, detail="Account unavailable")
    current_user = locked_user
    update_data = payload.model_dump(exclude_unset=True)
    update_data.pop("is_active", None)
    if update_data.pop("phone", current_user.phone) != current_user.phone:
        raise HTTPException(status_code=409, detail="Verify your phone number before changing it.")

    if "avatar_asset_id" in update_data:
        avatar_asset_id = update_data.pop("avatar_asset_id")
        if avatar_asset_id is None:
            current_user.avatar_asset_id = None
            current_user.avatar_url = None
        else:
            asset = await resolve_avatar_asset(
                db,
                client_id=current_user.client_id,
                asset_id=avatar_asset_id,
            )
            if not asset:
                raise HTTPException(status_code=404, detail="Avatar media asset not found")
            if not (asset.content_type or "").startswith("image/"):
                raise HTTPException(status_code=422, detail="Avatar media asset must be an image")
            current_user.avatar_asset_id = asset.id
            current_user.avatar_url = asset.url

    for field, value in update_data.items():
        setattr(current_user, field, value)
    try:
        await db.flush()
    except DBAPIError as exc:
        await db.rollback()
        if "value too long for type character varying" not in str(exc).lower():
            raise
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="One or more profile fields are invalid or exceed allowed length",
        )

    await db.refresh(current_user)
    asset_map = await load_avatar_asset_map(
        db,
        client_id=current_user.client_id,
        users=[current_user],
    )
    return serialize_end_user(current_user, asset_map)


