from functools import lru_cache
from typing import Dict, List, Literal

from pydantic import Field
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    APP_NAME: str = "StreamTVDepot"
    APP_ENV: str = "development"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"
    LEGAL_ARCHIVE_KEYS: List[str] = Field(default_factory=list, repr=False)
    LEGAL_RETENTION_DAYS: Dict[str, int] = Field(default_factory=dict)
    LEGAL_ARCHIVE_OPERATORS: Dict[str, List[str]] = Field(default_factory=dict)
    LEGAL_ARCHIVE_PHONE_TENANTS: List[str] = Field(default_factory=list)

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://streamtvdepot:xxxxxx@localhost:5432/streamtvdepot"
    DATABASE_POOL_MODE: Literal["queue", "null"] = "queue"
    DATABASE_POOL_SIZE: int = 5
    DATABASE_MAX_OVERFLOW: int = 5
    DATABASE_POOL_TIMEOUT: int = 30

    # Redis
    REDIS_URL: str = "redis://localhost:6379"
    CELERY_BROKER_URL: str = ""
    CELERY_RESULT_BACKEND: str = ""
    BILLING_WORKER_CONCURRENCY: int = 4
    BILLING_TASK_TIME_LIMIT_SECONDS: int = 120
    BILLING_RENEWAL_DISPATCH_BATCH_SIZE: int = 500
    NOTIFICATION_WORKER_CONCURRENCY: int = 4
    NOTIFICATION_TASK_TIME_LIMIT_SECONDS: int = 90
    REMINDER_DISPATCH_BATCH_SIZE: int = 1000

    # Security
    SECRET_KEY: str = "213ad5a888c1792e78a288c915de61c17c32fb8739aa623f9cafe545"
    ALTCHA_HMAC_KEY: str = "213ad5a888c1792e78a288c915de61c17c32fb8739aa623f9cafe54592c3e3"
    ALGORITHM: str = "HS256"
    # Large media uploads can run long on slower networks; keep admin access
    # tokens valid long enough to complete presign/upload/confirm safely.
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 180
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    END_USER_REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    LOGIN_2FA_TENANT_SEND_LIMIT_PER_HOUR: int = Field(default=1000, ge=1)
    EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS: int = 48

    # When True, end users must verify their email before they can log in.
    END_USER_EMAIL_VERIFICATION_REQUIRED: bool = False

    # CORS
    # In production add all client domains here, or use ALLOWED_ORIGINS_REGEX.
    # e.g. ["https://xyz.com","https://admin.streamtvdepot.com","https://abc.tv","https://admin.abc.tv"]
    ALLOWED_ORIGINS: List[str] = ["http://localhost","http://localhost:3002","http://localhost:3003","http://localhost:8000","http://localhost:8001","https://www.streamtvdepot.com","https://streamtvdepot.com","https://preview.streamtvdepot.com","https://console.streamtvdepot.com","https://kalingotv.streamtvdepot.com", "https://kalingo.tv"]

    ALLOWED_ORIGINS_REGEX: str = (
        r"https://(?:[a-z0-9-]+\.)*(?:streamtvdepot\.com|kalingo\.tv)"
    )
    """Optional regex that matches any origin — useful for wildcard client domains in production.
    e.g. r'https://(.*.streamtvdepot.com|.*.kalingo.tv)'"""

    # Preview deployment base domain (e.g. "preview.streamtvdepot.com").
    # When set, all <slug>.<PREVIEW_BASE_DOMAIN> origins are automatically
    # allowed in both the FastAPI CORS middleware and the S3 CORS policy.
    PREVIEW_BASE_DOMAIN: str = ""

    # SuperAdmin seed
    SUPERADMIN_EMAIL: str = "superadmin@streamtvdepot.com"
    SUPERADMIN_PASSWORD: str = "xxxxxx"

    # AWS CREDENTIALS and Storage
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""
    AWS_REGION: str = "us-east-1"
    STORAGE_BACKEND: str = "local"
    LOCAL_BRANDING_DIR: str = "uploads/branding"
    AWS_S3_BUCKET: str = ""
    AWS_S3_STORAGE_CLASS: str = "STANDARD"
    PARTNER_DELIVERY_ENABLED: bool = False
    PARTNER_DELIVERY_PRIVATE_SOURCES_CONFIRMED: bool = False
    PARTNER_DELIVERY_BUCKET_PREFIX: str = "stv-delivery"
    PARTNER_DELIVERY_REGION: str = "us-east-1"
    PARTNER_DELIVERY_ROLE_ARN: str = ""
    PARTNER_INGEST_MAX_CSV_BYTES: int = 10_485_760
    PARTNER_INGEST_MAX_ROWS: int = 10000
    PARTNER_INGEST_MAX_ATTEMPTS: int = 8

    # AWS MediaConvert (ABR transcoding)
    # MEDIACONVERT_ENDPOINT is optional – if left empty it is auto-discovered
    # at runtime via boto3 describe_endpoints() and cached in-process.
    # You can still pin it explicitly for faster cold starts:
    #   aws mediaconvert describe-endpoints --region us-east-1
    MEDIACONVERT_ENDPOINT: str = ""           # optional: https://xxxxxxxx.mediaconvert.us-east-1.amazonaws.com
    MEDIACONVERT_ROLE_ARN: str = ""           # IAM Role ARN with MediaConvert + S3 r/w permissions
    MEDIACONVERT_QUEUE_ARN: str = "Default"   # ARN or name of the MediaConvert queue

    # S3 output for HLS segments (can be the same as AWS_S3_BUCKET)
    MEDIACONVERT_OUTPUT_BUCKET: str = ""      # Defaults to AWS_S3_BUCKET when empty
    MEDIACONVERT_OUTPUT_PREFIX: str = "hls"   # S3 prefix for transcoded output

    # CloudFront CDN (optional – serves HLS segments; falls back to S3 URLs)
    CLOUDFRONT_DOMAIN: str = ""               # e.g. d1234567890abc.cloudfront.net
    CLOUDFRONT_DISTRIBUTION_ID: str = ""      # e.g. E1234ABCDEFGHIJ – required for cache invalidation on HLS regeneration
    VOD_CF_KEY_PAIR_ID: str = ""
    VOD_CF_PRIVATE_KEY_PEM: str = ""

    # Public URL of this backend service as seen by browsers.
    # Used to construct HLS proxy URLs returned in the API.
    # Dev default:  http://localhost:8001
    # Production:   https://api.yourdomain.com  (or https://yourdomain.com when behind nginx)
    BACKEND_PUBLIC_URL: str = "https://console.streamtvdepot.com"
    FRONTEND_PUBLIC_URL: str = "https://console.streamtvdepot.com"

    # DRM – AES-128 HLS Encryption
    # Generate with: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    DRM_FERNET_KEY: str = ""                  # Fernet key used to encrypt stored AES-128 video keys
    # The base URL that players call to fetch the AES-128 decryption key.
    # This value is baked into the HLS manifest's #EXT-X-KEY URI by MediaConvert.
    # Example: https://api.yourdomain.com/api/v1/drm/key
    DRM_KEY_DELIVERY_BASE_URL: str = ""

    # RTMP Live Streaming
    # Host of the EC2/VPS running Nginx-RTMP (IP or domain, no protocol prefix)
    RTMP_SERVER_HOST: str = ""          # e.g. "203.0.113.10" or "rtmp.yourdomain.com"
    RTMP_APP_NAME: str = "live"         # Nginx RTMP application name
    # Base HTTP URL where Nginx serves HLS segments
    RTMP_HLS_BASE_URL: str = ""         # e.g. "http://203.0.113.10/hls"
    # Local directory where recorded live streams are written as MP4 files.
    RTMP_RECORDINGS_DIR: str = "/recordings"
    INTERNAL_RTMP_AUTH_TOKEN: str = ""
    PLAYBACK_URL_TTL_SECONDS: int = 900
    PLAYBACK_CF_KEY_PAIR_ID: str = ""
    PLAYBACK_CF_PRIVATE_KEY_PEM: str = ""
    PLAYBACK_PROTECTED_CDN_HOSTS: List[str] = ["dl8tsfs5d3hbb.cloudfront.net"]
    PLAYBACK_GEO_AUTH_SECRET: str = ""

    # OTT Ads (Hybrid model: CSAI VMAP/VAST + SSAI)
    AD_HYBRID_DEFAULT_MODE: str = "hybrid"   # hybrid | csai | ssai | none
    AD_CSAI_DEFAULT_VMAP_TAG_URL: str = ""   # Google Ad Manager VMAP URL
    AD_CSAI_DEFAULT_VAST_TAG_URL: str = ""   # Fallback VAST URL
    AD_CSAI_TIMEOUT_SECONDS: int = 8
    AD_CSAI_SHOW_COUNTDOWN: bool = True

    # SSAI stitcher base URL (optional). Example:
    # https://ssai.example.com/stitch
    # The playback resolver appends stream + content query params.
    SSAI_BASE_URL: str = ""
    SSAI_ENABLED_FOR_VOD: bool = True
    SSAI_ENABLED_FOR_LIVE: bool = True

    # ── Managed live pipeline: MediaLive → MediaPackage v2 → CloudFront (+ MediaTailor SSAI) ──
    # "aws" provisions per-channel AWS resources for RTMP channels; "legacy" keeps nginx-rtmp.
    LIVE_PIPELINE: Literal["legacy", "aws"] = "legacy"
    LIVE_RESOURCE_PREFIX: str = "stv"
    # Region for MediaLive/MediaPackage/MediaTailor and harvest S3 access; empty → AWS_REGION.
    # Keep it equal to the region of the VOD bucket (MediaPackage exports straight into it).
    LIVE_AWS_REGION: str = ""
    MEDIALIVE_ROLE_ARN: str = ""                     # role MediaLive assumes (needs mediapackagev2:PutObject)
    MEDIALIVE_CHANNEL_CLASS: Literal["STANDARD", "SINGLE_PIPELINE"] = "STANDARD"
    # Existing input security group; when empty one is created from LIVE_INGEST_ALLOWED_CIDRS.
    MEDIALIVE_INPUT_SECURITY_GROUP_ID: str = ""
    # Encoder egress CIDRs allowed to push RTMP. No default: an open ingest must be an explicit choice.
    LIVE_INGEST_ALLOWED_CIDRS: List[str] = []
    LIVE_AUTO_STOP_IDLE_MINUTES: int = 15            # stop a RUNNING channel with no encoder input this long (0 = off)
    LIVE_SEGMENT_SECONDS: int = 2
    LIVE_DVR_WINDOW_SECONDS: int = 14_400            # MediaPackage start-over window (max 14 days)
    MEDIAPACKAGE_CHANNEL_GROUP: str = "stv-live"
    LIVE_HLS_AD_MARKER: Literal["DATERANGE", "SCTE35_ENHANCED"] = "DATERANGE"

    # CloudFront in front of MediaPackage segments and MediaTailor manifests.
    LIVE_CLOUDFRONT_DOMAIN: str = ""                 # e.g. live.streamtvdepot.com
    LIVE_CLOUDFRONT_DISTRIBUTION_ARN: str = ""       # lets MediaPackage trust the distribution (OAC)
    LIVE_CF_KEY_PAIR_ID: str = ""                    # CloudFront public key ID in the trusted key group
    LIVE_CF_PRIVATE_KEY_PEM: str = ""                # matching RSA private key (PEM, \n-escaped allowed)
    LIVE_CF_COOKIE_DOMAIN: str = ""                  # e.g. .streamtvdepot.com — must cover LIVE_CLOUDFRONT_DOMAIN
    LIVE_CF_COOKIE_TTL_SECONDS: int = 900
    # Tenant custom domain → its first-party video host (must be a subdomain of that domain), e.g.
    # {"kalingo.tv": "live.kalingo.tv"}. Each host must also be an alias on the CloudFront distribution.
    LIVE_TENANT_CDN_DOMAINS: Dict[str, str] = {}
    # MediaTailor transcode profile used to condition ad creatives to the live ladder (account setup required).
    LIVE_MEDIATAILOR_TRANSCODE_PROFILE: str = ""

    # MediaTailor server-side ad insertion
    LIVE_MEDIATAILOR_ENABLED: bool = True
    # Default ad decision server; macros like [session.id] are expanded by MediaTailor.
    # When empty the platform's own VAST endpoint (/public/playback/live-stream/{id}/vast.xml) is used.
    LIVE_AD_DECISION_SERVER_URL: str = ""
    LIVE_SLATE_AD_URL: str = ""
    LIVE_AD_MAX_BREAK_SECONDS: int = 300

    # Stripe
    STRIPE_SECRET_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""
    # When set, /webhooks/stripe/{slug} routes to the platform handler for this slug
    PLATFORM_STRIPE_SLUG: str = ""

    # Email
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    EMAILS_FROM_EMAIL: str = "noreply@streamtvdepot.com"
    BREVO_API_KEY: str = ""
    BREVO_SENDER_EMAIL: str = ""
    BREVO_SENDER_NAME: str = "StreamTVDepot"

    model_config = {"env_file": ".env", "case_sensitive": True}


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
