import logging

from sqlalchemy import select, text

from app.api.v1.admin.content.epg import refresh_saved_xmltv
from app.core.database import AsyncSessionLocal
from app.models.client.content import LiveStream

logger = logging.getLogger(__name__)

_EPG_REFRESH_LOCK_ID = 726841937521


async def refresh_external_epg_feeds() -> None:
    async with AsyncSessionLocal() as guard:
        acquired = await guard.scalar(
            text("SELECT pg_try_advisory_xact_lock(:lock_id)"),
            {"lock_id": _EPG_REFRESH_LOCK_ID},
        )
        if not acquired:
            logger.info("Skipping scheduled EPG refresh: another worker is running it")
            return

        result = await guard.execute(
            select(LiveStream.id, LiveStream.client_id)
            .where(
                LiveStream.source == "external",
                LiveStream.epg_url.is_not(None),
                LiveStream.epg_url != "",
            )
            .order_by(LiveStream.id)
        )
        channels = result.all()
        refreshed = 0
        failures = 0
        for channel_id, client_id in channels:
            try:
                async with AsyncSessionLocal() as db:
                    await refresh_saved_xmltv(channel_id, client_id, db, external_only=True)
                refreshed += 1
            except Exception:
                failures += 1
                logger.exception("Scheduled EPG refresh failed for channel %s (client %s)", channel_id, client_id)

        logger.info("Scheduled EPG refresh finished: %s refreshed, %s failed", refreshed, failures)
        if failures:
            raise RuntimeError(f"EPG refresh failed for {failures} of {len(channels)} channels; see server logs")