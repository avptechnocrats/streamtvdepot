import uuid
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import Integer, and_, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.public.router import _resolve_client
from app.core.database import get_db
from app.core.dependencies import get_current_end_user_optional
from app.models.client.content import Episode, LiveStream, PPVEvent, Video
from app.models.client.playback_analytics import PlaybackActivityInterval, PlaybackAnalyticsSession

router = APIRouter()


class PlaybackUpdate(BaseModel):
    session_id: uuid.UUID
    content_type: Literal["video", "episode", "live_stream", "ppv_event"]
    content_id: uuid.UUID
    platform: Literal["web", "ios", "android"]
    sequence: int = Field(ge=1, le=1000000)
    playing: bool = False
    started: bool = False
    watch_seconds: int = Field(default=0, ge=0, le=86400)
    max_position_seconds: int = Field(default=0, ge=0, le=604800)
    duration_seconds: int = Field(default=0, ge=0, le=604800)
    completed: bool = False
    error_count: int = Field(default=0, ge=0, le=1000)
    buffer_count: int = Field(default=0, ge=0, le=1000)


@router.get("/playback-analytics/session")
async def new_playback_analytics_session():
    return {"session_id": str(uuid.uuid4())}


@router.post("/playback-analytics")
async def update_playback_analytics(
    payload: PlaybackUpdate,
    slug: str = Query(...),
    db: AsyncSession = Depends(get_db),
    user=Depends(get_current_end_user_optional),
):
    client = await _resolve_client(slug, db)
    if user and user.client_id != client.id:
        raise HTTPException(status_code=403, detail="Invalid tenant")
    content_model = {"video": Video, "episode": Episode, "live_stream": LiveStream, "ppv_event": PPVEvent}[payload.content_type]
    content_exists = await db.scalar(select(content_model.id).where(content_model.id == payload.content_id, content_model.client_id == client.id))
    if not content_exists:
        raise HTTPException(status_code=404, detail="Content not found")

    table = PlaybackAnalyticsSession
    values = payload.model_dump(exclude={"sequence", "playing"})
    values.update(id=uuid.uuid4(), client_id=client.id, user_id=user.id if user else None, country=db.info.get("partner_country"), last_sequence=payload.sequence)
    statement = insert(table).values(**values)
    excluded = statement.excluded
    elapsed = func.greatest(0, func.extract("epoch", func.now() - table.last_seen_at).cast(Integer) + 5)
    statement = statement.on_conflict_do_update(
        constraint="uq_playback_analytics_client_session",
        set_={
            "last_seen_at": func.now(),
            "last_sequence": excluded.last_sequence,
            "country": func.coalesce(table.country, excluded.country),
            "started": table.started | excluded.started,
            "watch_seconds": func.greatest(table.watch_seconds, func.least(excluded.watch_seconds, table.watch_seconds + elapsed)),
            "max_position_seconds": func.greatest(table.max_position_seconds, excluded.max_position_seconds),
            "duration_seconds": func.greatest(table.duration_seconds, excluded.duration_seconds),
            "completed": table.completed | excluded.completed,
            "error_count": func.greatest(table.error_count, excluded.error_count),
            "buffer_count": func.greatest(table.buffer_count, excluded.buffer_count),
        },
        where=and_(
            table.content_type == excluded.content_type,
            table.content_id == excluded.content_id,
            table.platform == excluded.platform,
            or_(excluded.user_id.is_(None), table.user_id.is_not_distinct_from(excluded.user_id)),
            table.last_sequence < excluded.last_sequence,
        ),
    ).returning(table.id)
    session_id = (await db.execute(statement)).scalar_one_or_none()
    if session_id and payload.content_type == "live_stream":
        interval = PlaybackActivityInterval
        interval_update = update(interval).where(interval.client_id == client.id, interval.session_id == session_id, interval.ended_at.is_(None))
        if payload.playing and payload.started:
            await db.execute(interval_update.where(interval.last_seen_at < func.now() - timedelta(seconds=60)).values(ended_at=interval.last_seen_at + timedelta(seconds=60)))
            updated_id = await db.scalar(interval_update.values(last_seen_at=func.now()).returning(interval.id))
            if not updated_id:
                db.add(interval(id=uuid.uuid4(), client_id=client.id, session_id=session_id))
        else:
            await db.execute(interval_update.values(last_seen_at=func.now(), ended_at=func.least(func.now(), interval.last_seen_at + timedelta(seconds=60))))
    return {"ok": True}