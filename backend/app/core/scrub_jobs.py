import asyncio
import logging
import re
import tempfile
from datetime import timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.storage import get_s3_client, presign_get_url
from app.models.client.content import MediaAssetRendition, ScrubJob, TranscodeJob, Video

logger = logging.getLogger(__name__)
HEARTBEAT_SECONDS = 20
LEASE_DURATION = timedelta(seconds=90)


async def invalidate_scrubs(db, client_id, manifest):
    await db.execute(delete(ScrubJob).where(ScrubJob.client_id == client_id, ScrubJob.manifest == manifest))


async def enqueue_scrubs(db, client_id, *, video_id=None, manifest=None, retry=False):
    query = select(Video.hls_manifest_key).where(
        Video.client_id == client_id, Video.deleted_at.is_(None), Video.hls_manifest_key.isnot(None),
    )
    if video_id:
        query = query.where(Video.id == video_id)
    if manifest:
        query = query.where(Video.hls_manifest_key == manifest)
    sources = query.distinct().subquery()
    statement = insert(ScrubJob).from_select(
        ["client_id", "manifest", "status", "generation", "updated_at"],
        select(func.cast(client_id, ScrubJob.client_id.type), sources.c.hls_manifest_key,
               func.cast("pending", ScrubJob.status.type), func.gen_random_uuid(), func.now()).where(sources.c.hls_manifest_key != ""),
    )
    if retry:
        statement = statement.on_conflict_do_update(
            index_elements=[ScrubJob.client_id, ScrubJob.manifest],
            set_={"status": "pending", "generation": statement.excluded.generation, "updated_at": func.now(), "error": None},
            where=ScrubJob.status == "failed",
        )
    else:
        statement = statement.on_conflict_do_nothing()
    result = await db.execute(statement)
    return result.rowcount


async def queue_completed_video(db, client_id, manifest):
    await db.flush()
    try:
        async with db.begin_nested():
            await enqueue_scrubs(db, client_id, manifest=manifest)
    except Exception:
        logger.exception("Unable to enqueue timeline previews for client %s", client_id)


def sprite_prefix(manifest, generation):
    return f"{manifest.rsplit('/', 1)[0]}/thumbnails/{generation}"


def _lowest_playlist(storage, bucket, manifest):
    import m3u8

    directory = manifest.rsplit("/", 1)[0]

    def key_for(filename):
        if not re.fullmatch(r"[\w.-]+\.(?:ts|m3u8)", filename):
            raise ValueError("Unsupported HLS layout")
        return f"{directory}/{filename}"

    def read(key):
        body = storage.get_object(Bucket=bucket, Key=key)["Body"]
        try:
            return m3u8.loads(body.read().decode("utf-8"))
        finally:
            body.close()

    media = read(manifest)
    if media.is_variant:
        variant = min(media.playlists, key=lambda item: item.stream_info.bandwidth)
        media = read(key_for(variant.uri))
    if not media.is_endlist or not media.segments or any(media.keys):
        raise ValueError("Original upload required")
    lines = ["#EXTM3U", "#EXT-X-VERSION:3", f"#EXT-X-TARGETDURATION:{media.target_duration}"]
    for segment in media.segments:
        if segment.byterange or segment.init_section or not segment.uri.endswith(".ts"):
            raise ValueError("Unsupported HLS segment")
        url = storage.generate_presigned_url("get_object", Params={"Bucket": bucket, "Key": key_for(segment.uri)}, ExpiresIn=9000)
        lines.extend([f"#EXTINF:{segment.duration},", url])
    return "\n".join([*lines, "#EXT-X-ENDLIST", ""])


def _generate(manifest, generation, original):
    from app.core.scrub_sprites import generate_sprites

    bucket = settings.MEDIACONVERT_OUTPUT_BUCKET or settings.AWS_S3_BUCKET
    storage = get_s3_client()
    prefix = sprite_prefix(manifest, generation)

    def upload(filename, data, mime):
        storage.put_object(Bucket=bucket, Key=f"{prefix}/{filename}", Body=data, ContentType=mime)

    try:
        playlist = _lowest_playlist(storage, bucket, manifest)
    except Exception:
        source = presign_get_url(original, expires_in=9000) if original else None
        if not source:
            raise ValueError("No supported preview source") from None
        return generate_sprites(source, upload)
    with tempfile.NamedTemporaryFile(mode="w", suffix=".m3u8") as source:
        source.write(playlist)
        source.flush()
        return generate_sprites(source.name, upload, playlist=True)


def _active_job(client_id, manifest, generation):
    return update(ScrubJob).where(
        ScrubJob.client_id == client_id, ScrubJob.manifest == manifest,
        ScrubJob.generation == generation, ScrubJob.status == "processing",
    )


async def _heartbeat(client_id, manifest, generation):
    while True:
        await asyncio.sleep(HEARTBEAT_SECONDS)
        try:
            async with AsyncSessionLocal() as db:
                result = await db.execute(_active_job(client_id, manifest, generation).values(updated_at=func.now()))
                await db.commit()
                if not result.rowcount:
                    return
        except Exception:
            logger.warning("Could not renew preview job %s", generation)


async def _process_one():
    async with AsyncSessionLocal() as db:
        if not await db.scalar(select(func.pg_try_advisory_xact_lock(73109124))):
            return False
        await db.execute(update(ScrubJob).where(
            ScrubJob.status == "processing", ScrubJob.updated_at < func.now() - LEASE_DURATION,
        ).values(status="pending", generation=func.gen_random_uuid(), updated_at=func.now(), error=None))
        if await db.scalar(select(ScrubJob.client_id).where(ScrubJob.status == "processing").limit(1)):
            await db.commit()
            return False
        job = await db.scalar(select(ScrubJob).where(ScrubJob.status == "pending").order_by(ScrubJob.updated_at).limit(1).with_for_update())
        if not job:
            await db.commit()
            return False
        client_id, manifest, generation = job.client_id, job.manifest, job.generation
        video = (await db.execute(select(Video.id, Video.media_asset_rendition_id).where(
            Video.client_id == client_id, Video.hls_manifest_key == manifest, Video.deleted_at.is_(None),
        ).limit(1))).first()
        if not video:
            await db.delete(job)
            await db.commit()
            return True
        if video.media_asset_rendition_id:
            original = await db.scalar(select(MediaAssetRendition.source_s3_key).where(
                MediaAssetRendition.client_id == client_id, MediaAssetRendition.id == video.media_asset_rendition_id,
                MediaAssetRendition.hls_manifest_key == manifest,
            ))
        else:
            original = await db.scalar(select(TranscodeJob.input_s3_key).where(
                TranscodeJob.client_id == client_id, TranscodeJob.video_id == video.id,
                TranscodeJob.media_asset_rendition_id.is_(None), TranscodeJob.status == "complete",
            ).order_by(TranscodeJob.completed_at.desc()).limit(1))
        job.status, job.updated_at = "processing", func.now()
        await db.commit()

    error = None
    heartbeat = asyncio.create_task(_heartbeat(client_id, manifest, generation))
    try:
        await asyncio.to_thread(_generate, manifest, generation, original)
    except Exception as exc:
        logger.warning("Preview generation %s failed: %s", generation, type(exc).__name__)
        error = "Generation failed. Check the HLS output and original upload."
    finally:
        heartbeat.cancel()
        await asyncio.gather(heartbeat, return_exceptions=True)
    async with AsyncSessionLocal() as db:
        await db.execute(_active_job(client_id, manifest, generation).values(
            status="failed" if error else "complete", error=error, updated_at=func.now(),
        ))
        await db.commit()
    return True


async def run_scrub_worker():
    while True:
        try:
            if await _process_one():
                continue
        except Exception:
            logger.exception("Preview queue sweep failed")
        await asyncio.sleep(10)