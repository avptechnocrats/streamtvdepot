import uuid
import asyncio
import re
import secrets
import smtplib
from typing import Any

import httpx
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import APIRouter, Depends, HTTPException, status
from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.dependencies import get_current_client_admin
from app.core.security import decrypt_secret, encrypt_secret
from app.core.sms import phone_rate_limit, send_sms_otp
from app.core.smtp import send_email_via_smtp
from app.core.email_templates import generate_professional_email_html
from app.core.storage import cache_logo_locally, get_s3_client, presign_get_url
from app.core.system_mail import SmtpConfigurationError, _resolve_smtp_config, get_client_logo_url, get_platform_logo_url
from app.models.superadmin.client import Client
from app.models.superadmin.settings import SuperadminSettings
from app.schemas.client.site_settings import (
    LogoPresignRequest,
    LogoPresignResponse,
    SiteSettingsIn,
    SiteSettingsOut,
    GeneralSettingsOut,
    EmailSettingsOut,
    SmsSettingsIn,
    SmsSettingsOut,
    SmsTestRequest,
    GoogleOAuthSettingsOut,
    SocialAuthSettingsOut,
    SmtpTestRequest,
    SmtpTestResponse,
)

router = APIRouter()

_ALLOWED_LOGO_TYPES = {"image/jpeg", "image/png", "image/webp"}
_ALLOWED_FAVICON_TYPES = _ALLOWED_LOGO_TYPES | {"image/x-icon", "image/vnd.microsoft.icon"}


def _smtp_error_detail(
    exc: Exception,
    provided_password: str | None,
    mail_login: str | None,
    mail_server: str | None,
) -> str:
    is_brevo = (mail_server or "").strip().lower() == "smtp-relay.brevo.com"

    if isinstance(exc, smtplib.SMTPAuthenticationError):
        if provided_password and provided_password != provided_password.strip():
            return (
                "SMTP authentication failed (535). SMTP password contains leading/trailing spaces. "
                "Re-enter the key without extra spaces."
            )
        if is_brevo and mail_login and "@" not in mail_login:
            return (
                f"SMTP authentication failed (535). Brevo SMTP login '{mail_login}' looks like a key name or display name, not an email. "
                "Set Login to your Brevo account email address (e.g. you@company.com). "
                "The SMTP key name shown in Brevo panel is NOT the login — only the key value (xsmtpsib-...) is used as password."
            )
        if is_brevo:
            return (
                "SMTP authentication failed (535). Check your Brevo SMTP credentials: "
                "Login must be your Brevo account email address; Password must be the SMTP key value (xsmtpsib-...)."
            )
        if provided_password and provided_password.startswith("xkeysib-"):
            return (
                "SMTP authentication failed (535). You appear to be using a Brevo API key "
                "(xkeysib-...). For SMTP, use Brevo SMTP key (xsmtpsib-...) as password and "
                "the correct SMTP login username/email."
            )
        return (
            "SMTP authentication failed (535). Verify SMTP login and password. "
            "For Brevo, password must be SMTP key (xsmtpsib-...), not API key (xkeysib-...)."
        )

    msg = str(exc)
    if "5.7.8" in msg or "Authentication failed" in msg:
        if provided_password and provided_password != provided_password.strip():
            return (
                "SMTP authentication failed. SMTP password contains leading/trailing spaces. "
                "Re-enter the key without extra spaces."
            )
        if is_brevo and mail_login and "@" not in mail_login:
            return (
                f"SMTP authentication failed. Brevo SMTP login '{mail_login}' looks like a key name or display name, not an email. "
                "Set Login to your Brevo account email address (e.g. you@company.com)."
            )
        if is_brevo:
            return (
                "SMTP authentication failed. Check your Brevo SMTP credentials: "
                "Login must be your Brevo account email address; Password must be the SMTP key value (xsmtpsib-...)."
            )
        if provided_password and provided_password.startswith("xkeysib-"):
            return (
                "SMTP authentication failed. You appear to be using a Brevo API key "
                "(xkeysib-...). For SMTP, use Brevo SMTP key (xsmtpsib-...)."
            )
        return (
            "SMTP authentication failed. Verify SMTP login/password. "
            "For Brevo, use xsmtpsib-... as SMTP password."
        )

    return f"SMTP test failed: {exc}"


def _resolve_field(payload_value, db_value, env_value):
    if payload_value is not None:
        return payload_value, "payload"
    if db_value is not None and str(db_value).strip() != "":
        return db_value, "db"
    if env_value is not None and str(env_value).strip() != "":
        return env_value, "env"
    return None, "missing"


# ─── Helpers ──────────────────────────────────────────────────────────────────

async def _get_client(client_id: uuid.UUID, db: AsyncSession) -> Client:
    result = await db.execute(select(Client).where(Client.id == client_id))
    client = result.scalar_one_or_none()
    if client is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Client not found")
    return client


def _build_response(cfg: dict, client_name: str | None = None) -> SiteSettingsOut:
    """Convert the raw site_config dict into a typed response."""
    logo_s3_key: str | None = cfg.get("logo_s3_key")
    favicon_s3_key: str | None = cfg.get("favicon_s3_key")
    logo_url: str | None = None
    if logo_s3_key:
        logo_url = presign_get_url(logo_s3_key, inline=True)
    favicon_url: str | None = None
    if favicon_s3_key:
        favicon_url = presign_get_url(favicon_s3_key, inline=True)

    # Extract social auth settings
    google_oauth_cfg = cfg.get("social_auth", {}).get("google", {}) if cfg.get("social_auth") else {}
    sms_cfg = cfg.get("sms") or {}

    return SiteSettingsOut(
        general=GeneralSettingsOut(
            site_title=cfg.get("site_title"),
            site_url=cfg.get("site_url"),
            tagline=cfg.get("tagline"),
            site_language=cfg.get("site_language"),
            copyright_text=cfg.get("copyright_text"),
            logo_s3_key=logo_s3_key,
            logo_url=logo_url,
            favicon_s3_key=favicon_s3_key,
            favicon_url=favicon_url,
            contact_name=cfg.get("contact_name"),
            address1=cfg.get("address1"),
            address2=cfg.get("address2"),
            state=cfg.get("state"),
            zip_code=cfg.get("zip_code"),
            phone=cfg.get("phone"),
            contact_email=cfg.get("contact_email"),
            youtube_url=cfg.get("youtube_url"),
            instagram_url=cfg.get("instagram_url"),
            facebook_url=cfg.get("facebook_url"),
        ),
        email=EmailSettingsOut(
            admin_email=cfg.get("admin_email"),
            mail_server=cfg.get("mail_server"),
            mail_port=cfg.get("mail_port"),
            mail_login=cfg.get("mail_login"),
            mail_password_set=bool(cfg.get("mail_password_encrypted") or cfg.get("mail_password")),
        ),
        sms=SmsSettingsOut(
            enabled=sms_cfg.get("enabled", False),
            provider=sms_cfg.get("provider", "twilio"),
            account_sid=sms_cfg.get("account_sid"),
            auth_token_set=bool(sms_cfg.get("auth_token_encrypted")),
            verify_service_sid=sms_cfg.get("verify_service_sid"),
            msg91_auth_key_set=bool(sms_cfg.get("msg91_auth_key_encrypted")),
            msg91_template_id=sms_cfg.get("msg91_template_id"),
        ),
        social_auth=SocialAuthSettingsOut(
            google=GoogleOAuthSettingsOut(
                enabled=google_oauth_cfg.get("enabled", False),
                client_id=google_oauth_cfg.get("client_id"),
                client_secret_set=bool(google_oauth_cfg.get("client_secret")),
                redirect_uri=google_oauth_cfg.get("redirect_uri"),
            )
        ),
        client_name=client_name,
        # Existing tenants predate onboarding and should not be redirected into it.
        onboarding_completed=cfg.get("onboarding_completed", True),
    )


# ─── GET settings ─────────────────────────────────────────────────────────────

@router.get("", response_model=SiteSettingsOut, summary="Get site settings")
async def get_site_settings(
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
) -> SiteSettingsOut:
    """Return the saved site settings for the current client."""
    client = await _get_client(admin._client_id, db)
    cfg: dict = dict(client.site_config) if client.site_config else {}
    return _build_response(cfg, client_name=client.name if client else None)


# ─── PUT settings ─────────────────────────────────────────────────────────────

def _updated_sms(current: dict, draft: SmsSettingsIn) -> dict:
    sms = dict(current)
    if "provider" not in draft.model_fields_set and sms.get("provider", "twilio") != "twilio":
        raise HTTPException(status_code=409, detail="Reload SMS settings and select a provider before saving.")
    if draft.provider == "twilio":
        account_sid = (draft.account_sid or "").strip()
        verify_service_sid = (draft.verify_service_sid or "").strip()
        token = (draft.auth_token or "").strip()
        if draft.enabled and not (account_sid and verify_service_sid and (token or sms.get("auth_token_encrypted"))):
            raise HTTPException(status_code=422, detail="Twilio Account SID, Auth Token, and Verify Service SID are required.")
        if draft.enabled and (not re.fullmatch(r"AC[0-9a-fA-F]{32}", account_sid) or not re.fullmatch(r"VA[0-9a-fA-F]{32}", verify_service_sid)):
            raise HTTPException(status_code=422, detail="Enter valid Twilio Account and Verify Service SIDs.")
        sms.update({"account_sid": account_sid, "verify_service_sid": verify_service_sid})
        if token:
            sms["auth_token_encrypted"] = encrypt_secret(token)
    else:
        template_id = (draft.msg91_template_id or "").strip()
        auth_key = (draft.msg91_auth_key or "").strip()
        if auth_key and not re.fullmatch(r"[!-~]+", auth_key):
            raise HTTPException(status_code=422, detail="Enter a valid MSG91 Auth Key without spaces or control characters.")
        if draft.enabled and not (template_id and (auth_key or sms.get("msg91_auth_key_encrypted"))):
            raise HTTPException(status_code=422, detail="MSG91 Auth Key and OTP Template ID are required.")
        sms["msg91_template_id"] = template_id
        if auth_key:
            sms["msg91_auth_key_encrypted"] = encrypt_secret(auth_key)
    sms.update({"enabled": draft.enabled, "provider": draft.provider})
    return sms


@router.put("", response_model=SiteSettingsOut, summary="Save site settings")
async def save_site_settings(
    payload: SiteSettingsIn,
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
) -> SiteSettingsOut:
    """Persist site settings into the client's ``site_config`` JSONB column.

    Only the keys present in the payload are written; any other data already
    stored in ``site_config`` is preserved.
    """
    client = await _get_client(admin._client_id, db)
    cfg: dict = dict(client.site_config) if client.site_config else {}

    if payload.general is not None:
        g = payload.general
        # For each simple text field: if the client explicitly sent the key
        # (including null = "clear"), write/remove it; if absent, leave alone.
        _GENERAL_TEXT_KEYS = (
            "site_title", "site_url", "tagline", "site_language", "copyright_text",
            "contact_name", "address1", "address2", "state", "zip_code", "phone", "contact_email",
            "youtube_url", "instagram_url", "facebook_url",
        )
        for key in _GENERAL_TEXT_KEYS:
            if key in g.model_fields_set:
                val = getattr(g, key)
                if val is not None:
                    cfg[key] = val
                else:
                    cfg.pop(key, None)
        if g.clear_logo:
            cfg.pop("logo_s3_key", None)
        elif g.logo_s3_key is not None:
            # Validate that the s3_key belongs to this client
            client_slug = getattr(admin, "_client_slug", "") or ""
            slug_prefix = f"{client_slug}/" if client_slug else None
            id_prefix = f"{str(admin._client_id)}/"
            if not (
                (slug_prefix and g.logo_s3_key.startswith(slug_prefix))
                or g.logo_s3_key.startswith(id_prefix)
            ):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Invalid logo_s3_key for this client",
                )
            try:
                await cache_logo_locally(admin._client_id, g.logo_s3_key)
            except (BotoCoreError, ClientError, OSError, ValueError) as exc:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Could not save the local logo copy. Please retry the upload.",
                ) from exc
            cfg["logo_s3_key"] = g.logo_s3_key
        if g.clear_favicon:
            cfg.pop("favicon_s3_key", None)
        elif g.favicon_s3_key is not None:
            client_slug = getattr(admin, "_client_slug", "") or ""
            slug_prefix = f"{client_slug}/" if client_slug else None
            id_prefix = f"{str(admin._client_id)}/"
            if not ((slug_prefix and g.favicon_s3_key.startswith(slug_prefix)) or g.favicon_s3_key.startswith(id_prefix)):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid favicon_s3_key for this client")
            cfg["favicon_s3_key"] = g.favicon_s3_key

    if payload.email is not None:
        e = payload.email
        if e.admin_email is not None:
            cfg["admin_email"] = e.admin_email
        if e.mail_server is not None:
            cfg["mail_server"] = e.mail_server
        if e.mail_port is not None:
            cfg["mail_port"] = e.mail_port
        if e.mail_login is not None:
            cfg["mail_login"] = e.mail_login
        if e.mail_password is not None:
            if e.mail_password:
                cfg["mail_password_encrypted"] = encrypt_secret(e.mail_password)
            else:
                cfg.pop("mail_password_encrypted", None)
            cfg.pop("mail_password", None)
        elif cfg.get("mail_password"):
            cfg["mail_password_encrypted"] = encrypt_secret(cfg.pop("mail_password"))

    if payload.sms is not None:
        cfg["sms"] = _updated_sms(cfg.get("sms") or {}, payload.sms)

    if payload.social_auth is not None:
        s = payload.social_auth
        if s.google is not None:
            g = s.google
            social_auth = dict(cfg.get("social_auth") or {})
            google = dict(social_auth.get("google") or {})
            client_id = g.client_id.strip() if g.client_id else None
            client_secret = g.client_secret.strip() if g.client_secret else google.get("client_secret")
            redirect_uri = g.redirect_uri.strip() if g.redirect_uri else None

            if g.enabled and not all((client_id, client_secret, redirect_uri)):
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Google OAuth requires a Client ID, Client Secret, and Redirect URI before it can be enabled.",
                )

            google.update({
                "enabled": g.enabled,
            })
            if g.client_id is not None:
                google["client_id"] = client_id
            if g.client_secret is not None:
                google["client_secret"] = g.client_secret.strip() if g.client_secret else None
            if g.redirect_uri is not None:
                google["redirect_uri"] = redirect_uri
            social_auth["google"] = google
            cfg["social_auth"] = social_auth

    if payload.onboarding_completed is not None:
        cfg["onboarding_completed"] = payload.onboarding_completed

    client.site_config = cfg
    await db.commit()
    await db.refresh(client)

    return _build_response(dict(client.site_config), client_name=client.name if client else None)


def _sms_test_provider_error(provider: str, error: httpx.HTTPStatusError) -> str:
    if provider != "twilio":
        return "Test SMS failed. Check the provider settings and recipient number."
    try:
        body = error.response.json()
        code = body.get("code") if isinstance(body, dict) else None
    except ValueError:
        code = None
    if type(code) is not int or not 10000 <= code <= 999999:
        code = None
    messages = {
        20003: "Check that the Account SID and Auth Token belong to the same Twilio account and are valid.",
        20404: "Check that the Verify Service SID exists in this Twilio account.",
        60200: "Check the phone number and Verify service configuration, including Custom Verification Code.",
        60203: "Twilio's verification send limit was reached. Wait before retrying.",
        60205: "The recipient number does not support SMS according to Twilio.",
        60212: "Too many verification requests were sent to this number. Wait before retrying.",
    }
    if code is not None:
        return f"Twilio rejected the test SMS (error {code}). {messages.get(code, 'Check the error in the Twilio Console.') }"
    if error.response.status_code == 429:
        return "Twilio rate-limited the test SMS. Wait before retrying."
    return "Twilio rejected the test SMS. Check the Verify service and account settings."


@router.post("/sms/test", summary="Send a test OTP without saving SMS settings")
async def test_site_sms(
    payload: SmsTestRequest,
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
) -> dict[str, str]:
    client = await _get_client(admin._client_id, db)
    current = (client.site_config or {}).get("sms") or {}
    sms = _updated_sms(current, payload.sms.model_copy(update={"enabled": True}))
    try:
        async with Redis.from_url(settings.REDIS_URL, socket_connect_timeout=2, socket_timeout=2) as cache:
            if not await phone_rate_limit(cache, f"sms-test:{client.id}", 3, 600):
                raise HTTPException(status_code=429, detail="Test SMS limit reached. Try again in 10 minutes.")
    except (RedisError, OSError):
        raise HTTPException(status_code=503, detail="SMS testing is temporarily unavailable.") from None
    try:
        if sms["provider"] == "msg91":
            credentials = ("msg91", "", decrypt_secret(sms["msg91_auth_key_encrypted"]), sms["msg91_template_id"])
        else:
            credentials = ("twilio", sms["account_sid"], decrypt_secret(sms["auth_token_encrypted"]), sms["verify_service_sid"])
        await send_sms_otp(credentials, payload.phone, f"{secrets.randbelow(1_000_000):06d}", cancel_previous=False)
    except httpx.HTTPStatusError as error:
        raise HTTPException(status_code=502, detail=_sms_test_provider_error(sms["provider"], error)) from None
    except (httpx.HTTPError, RuntimeError, ValueError):
        raise HTTPException(status_code=502, detail="Test SMS failed. Check the provider settings and recipient number.") from None
    return {"message": "The provider accepted the test SMS. Check the recipient phone for delivery."}


@router.post("/email/test", response_model=SmtpTestResponse, summary="Send SMTP test email")
async def test_site_smtp_connection(
    payload: SmtpTestRequest,
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
) -> SmtpTestResponse:
    """Send a test email to verify SMTP credentials for the current client."""
    client = await _get_client(admin._client_id, db)
    cfg: dict = dict(client.site_config) if client.site_config else {}

    overrides = payload.model_dump(exclude={"to_email", "subject", "message"}, exclude_none=True)
    draft_cfg = {**cfg, **overrides}
    if "mail_password" in overrides:
        draft_cfg.pop("mail_password_encrypted", None)
    sources = {
        field: "payload" if field in overrides else "db" if draft_cfg.get(field) else "missing"
        for field in ("mail_server", "mail_port", "mail_login", "mail_password", "admin_email")
    }
    if "mail_password" not in overrides and cfg.get("mail_password_encrypted"):
        sources["mail_password"] = "db"
    sources["from_email"] = sources.pop("admin_email")
    debug: dict[str, Any] = {
        "credential_source": sources,
        "used_db_stored_credentials": "db" in sources.values(),
        "used_env_fallback": False,
    }
    try:
        smtp_cfg = await _resolve_smtp_config(db, admin._client_id, tenant_config=draft_cfg)
    except SmtpConfigurationError as exc:
        debug["config_source"] = exc.source
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail={"message": str(exc), "debug": debug}) from exc
    if smtp_cfg is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail={"message": "No SMTP configuration is available.", "debug": debug})
    debug["config_source"] = smtp_cfg.source
    if smtp_cfg.source != "tenant_db":
        sources.update({field: smtp_cfg.source for field in sources})
    elif sources["from_email"] == "missing":
        sources["from_email"] = "mail_login"
    debug["used_db_stored_credentials"] = any(source in {"db", "superadmin_db"} for source in sources.values())
    debug["used_env_fallback"] = smtp_cfg.source == "env"

    mail_server, mail_port = smtp_cfg.host, smtp_cfg.port
    mail_login, mail_password = smtp_cfg.username, smtp_cfg.password
    from_email = smtp_cfg.from_email

    # Generate professional HTML email with client logo
    client = await _get_client(admin._client_id, db)
    cfg = dict(client.site_config) if client.site_config else {}
    
    logo_url = await get_client_logo_url(db, admin._client_id)
    
    company_name = cfg.get("site_title") or client.slug or "StreamTVDepot"
    footer_parts = []
    if cfg.get("address1"):
        footer_parts.append(cfg.get("address1"))
    if cfg.get("address2"):
        footer_parts.append(cfg.get("address2"))
    if cfg.get("phone"):
        footer_parts.append(f"Phone: {cfg.get('phone')}")
    if cfg.get("contact_email"):
        footer_parts.append(f"Email: {cfg.get('contact_email')}")
    
    footer_text = "\n".join(footer_parts) if footer_parts else None
    
    html_content = generate_professional_email_html(
        subject=payload.subject.strip(),
        body_text=payload.message,
        logo_url=logo_url,
        company_name=company_name,
        footer_text=footer_text,
    )

    try:
        await asyncio.to_thread(
            send_email_via_smtp,
            host=mail_server,
            port=int(mail_port),
            username=mail_login,
            password=mail_password,
            to_email=str(payload.to_email),
            from_email=from_email,
            subject=payload.subject.strip(),
            body_text=payload.message,
            body_html=html_content,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"message": _smtp_error_detail(exc, mail_password, mail_login, mail_server), "debug": debug},
        ) from exc

    return SmtpTestResponse(debug=debug)


# ─── Platform Issuer Info ─────────────────────────────────────────────────────

@router.get("/platform-issuer", summary="Get platform issuer information (company details)")
async def get_platform_issuer(
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    """Return the platform's (StreamTVDepot's) company information for invoices and letterhead.
    
    This is fetched from superadmin settings and is accessible to all client admins.
    Used to display company address, phone, and contact info in invoices.
    """
    result = await db.execute(select(SuperadminSettings).limit(1))
    settings_row = result.scalar_one_or_none()
    config = (settings_row.config if settings_row and settings_row.config else {})
    general = config.get("general", {})

    platform_logo_url = await get_platform_logo_url()

    return {
        "company_name": general.get("company_name"),
        "address1": general.get("address1"),
        "address2": general.get("address2"),
        "phone": general.get("phone"),
        "contact_email": general.get("contact_email"),
        "logo_url": platform_logo_url,
    }


# ─── Logo presign ─────────────────────────────────────────────────────────────

@router.post(
    "/logo/presign",
    response_model=LogoPresignResponse,
    summary="Get a presigned URL to upload the site logo",
)
async def presign_logo_upload(
    payload: LogoPresignRequest,
    admin=Depends(get_current_client_admin),
) -> LogoPresignResponse:
    """Return a presigned S3 PUT URL for direct browser-to-S3 logo upload."""
    if not settings.AWS_S3_BUCKET or not settings.AWS_ACCESS_KEY_ID or not settings.AWS_SECRET_ACCESS_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="S3 storage is not configured.",
        )

    allowed_types = _ALLOWED_FAVICON_TYPES if payload.asset_type == "favicon" else _ALLOWED_LOGO_TYPES
    if payload.content_type not in allowed_types:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unsupported file type: {payload.content_type}. Use JPEG, PNG, WebP, or ICO for favicons." if payload.asset_type == "favicon" else f"Unsupported file type: {payload.content_type}. Use JPEG, PNG, or WebP.",
        )

    ext = payload.filename.rsplit(".", 1)[-1].lower() if "." in payload.filename else "png"
    client_folder = getattr(admin, "_client_slug", "") or str(admin._client_id)
    s3_key = f"{client_folder}/{payload.asset_type}/{uuid.uuid4()}.{ext}"

    try:
        s3 = get_s3_client()
        upload_url = s3.generate_presigned_url(
            "put_object",
            Params={
                "Bucket": settings.AWS_S3_BUCKET,
                "Key": s3_key,
                "ContentType": payload.content_type,
            },
            ExpiresIn=3600,
        )
    except (BotoCoreError, ClientError) as exc:
        raise HTTPException(status_code=502, detail=f"S3 error: {exc}") from exc

    return LogoPresignResponse(upload_url=upload_url, s3_key=s3_key)
