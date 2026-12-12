"""
EPG (Electronic Program Guide) — Admin API
==========================================
Manages scheduled program entries for live TV channels (RTMP / SRT sources).

Endpoints
---------
GET    /epg/channels                              List RTMP/SRT channels for EPG management
GET    /epg/{channel_id}/timeline                 Get the timeline of programs for a channel
GET    /epg/{channel_id}/programs                 List programs (optionally filtered by date)
POST   /epg/{channel_id}/programs                 Create a single program
PUT    /epg/programs/{program_id}                 Update a program
DELETE /epg/programs/{program_id}                 Delete a program
POST   /epg/{channel_id}/programs/reorder         Bulk sort-order update (drag-drop)
POST   /epg/{channel_id}/import                   Import XMLTV via file upload or public URL
"""
from __future__ import annotations

import asyncio
import ipaddress
import socket
import uuid
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Annotated
from xml.etree import ElementTree as ET

import httpx
from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import and_, delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import get_current_client_admin
from app.models.client.content import ContentStatus, EPGProgram, LiveStream, Video
from app.schemas.client.content import (
    EPGImportResult,
    EPGProgramCreate,
    EPGProgramOut,
    EPGProgramUpdate,
    EPGReorderItem,
    EPGScheduleSave,
)

router = APIRouter()

_XMLTV_MAX_BYTES = 10 * 1024 * 1024


async def _fetch_xmltv_url(url: str) -> bytes:
    try:
        async with asyncio.timeout(30):
            async with httpx.AsyncClient(timeout=15, trust_env=False) as client:
                for redirect in range(6):
                    target = httpx.URL(url)
                    if target.scheme not in {"http", "https"} or not target.host or target.userinfo:
                        raise HTTPException(status_code=422, detail="Use a public HTTP or HTTPS XMLTV URL without embedded credentials")
                    port = target.port or (443 if target.scheme == "https" else 80)
                    addresses = await asyncio.get_running_loop().getaddrinfo(
                        target.host, port, type=socket.SOCK_STREAM,
                    )
                    if not addresses or any(not ipaddress.ip_address(address[4][0]).is_global for address in addresses):
                        raise HTTPException(status_code=422, detail="XMLTV URL must resolve to a public internet address")
                    pinned_url = target.copy_with(host=addresses[0][4][0])
                    async with client.stream(
                        "GET", pinned_url,
                        headers={"Host": target.netloc.decode("ascii"), "Accept": "application/xml, text/xml, */*"},
                        extensions={"sni_hostname": target.host},
                    ) as response:
                        if response.is_redirect:
                            location = response.headers.get("location")
                            if not location or redirect == 5:
                                raise HTTPException(status_code=422, detail="XMLTV URL has too many or invalid redirects")
                            url = str(target.join(location))
                            continue
                        response.raise_for_status()
                        content = bytearray()
                        async for chunk in response.aiter_bytes():
                            content.extend(chunk)
                            if len(content) > _XMLTV_MAX_BYTES:
                                raise HTTPException(status_code=413, detail="XMLTV feed too large (max 10 MB)")
                        return bytes(content)
    except (httpx.InvalidURL, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Invalid XMLTV URL") from exc
    except (httpx.HTTPError, OSError, TimeoutError) as exc:
        raise HTTPException(status_code=422, detail="Unable to download XMLTV feed. Check the URL and try again.") from exc
    raise HTTPException(status_code=422, detail="Unable to download XMLTV feed")


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _calc_end_time(start: datetime, duration_minutes: int) -> datetime:
    """Return end_time = start_time + duration, always UTC-aware."""
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    return start + timedelta(minutes=duration_minutes)


async def _get_channel_or_404(
    channel_id: uuid.UUID,
    client_id: uuid.UUID,
    db: AsyncSession,
    *,
    for_update: bool = False,
) -> LiveStream:
    query = select(LiveStream).where(
        LiveStream.id == channel_id,
        LiveStream.client_id == client_id,
    )
    if for_update:
        query = query.with_for_update().execution_options(populate_existing=True)
    result = await db.execute(query)
    channel = result.scalar_one_or_none()
    if channel is None:
        raise HTTPException(status_code=404, detail="Channel not found")
    return channel


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _on_air_snapshot(programs: list[EPGProgram], now: datetime) -> set[tuple[str, str, str, str]]:
    if not programs:
        return set()
    ordered = sorted(programs, key=lambda program: (program.sort_order, _utc(program.start_time)))
    if ordered[0].playout_mode == "loop":
        from app.api.v1.public.router import _project_loop_epg

        projected = _project_loop_epg(ordered, now, now + timedelta(microseconds=1))
        return {(program["id"], program["start_time"], program["end_time"], program["video_id"] or "") for program in projected}
    return {
        (str(program.id), _utc(program.start_time).isoformat(), _utc(program.end_time).isoformat(), str(program.video_id or ""))
        for program in ordered if _utc(program.start_time) <= now < _utc(program.end_time)
    }


async def _channel_programs(channel_id: uuid.UUID, client_id: uuid.UUID, db: AsyncSession) -> list[EPGProgram]:
    result = await db.execute(select(EPGProgram).where(EPGProgram.channel_id == channel_id, EPGProgram.client_id == client_id))
    return list(result.scalars().all())


def _ensure_on_air_unchanged(before: set[tuple[str, str, str, str]], after: set[tuple[str, str, str, str]]) -> None:
    if before and before != after:
        raise HTTPException(status_code=409, detail={
            "code": "epg_program_on_air",
            "message": "A program is currently on air. It cannot be removed or changed until it ends.",
        })


async def _get_program_or_404(
    program_id: uuid.UUID,
    client_id: uuid.UUID,
    db: AsyncSession,
) -> EPGProgram:
    result = await db.execute(
        select(EPGProgram).where(
            EPGProgram.id == program_id,
            EPGProgram.client_id == client_id,
        ).execution_options(populate_existing=True)
    )
    program = result.scalar_one_or_none()
    if program is None:
        raise HTTPException(status_code=404, detail="EPG program not found")
    return program


def _build_epg_programs(
    programmes: list[dict], channel_id: uuid.UUID, client_id: uuid.UUID,
) -> list[EPGProgram]:
    return [
        EPGProgram(
            client_id=client_id,
            channel_id=channel_id,
            video_id=None,
            title=programme["title"],
            description=programme["description"],
            start_time=programme["start_time"],
            end_time=programme["end_time"],
            duration_minutes=programme["duration_minutes"],
            category=programme["category"],
            rating=programme["rating"],
            thumbnail_url=None,
            sort_order=index,
        )
        for index, programme in enumerate(programmes)
    ]


async def _resolve_video_id_or_422(
    video_id: uuid.UUID | None,
    client_id: uuid.UUID,
    db: AsyncSession,
    *,
    partner_id: uuid.UUID | None = None,
) -> uuid.UUID | None:
    """Validate and lock an active, published video belonging to this tenant."""
    if video_id is None:
        return None

    query = select(Video.id).where(
        Video.id == video_id,
        Video.client_id == client_id,
        Video.deleted_at.is_(None),
        Video.is_active.is_(True),
        Video.status == ContentStatus.PUBLISHED,
    )
    if partner_id is not None:
        query = query.where(Video.partner_id == partner_id)
    result = await db.execute(query.with_for_update())
    row = result.first()
    if row is None:
        raise HTTPException(status_code=422, detail="Video must be active and published to be scheduled")
    return video_id


# ─── XMLTV parser ─────────────────────────────────────────────────────────────

_XMLTV_DT_FORMATS = [
    "%Y%m%d%H%M%S %z",   # 20260501120000 +0000
    "%Y%m%d%H%M%S%z",    # 20260501120000+0000
    "%Y%m%d%H%M%S",      # 20260501120000  (assume UTC)
]


def _parse_xmltv_dt(value: str) -> datetime | None:
    """Parse an XMLTV datetime string to a UTC-aware datetime."""
    value = value.strip()
    for fmt in _XMLTV_DT_FORMATS:
        try:
            dt = datetime.strptime(value, fmt)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc)
        except ValueError:
            continue
    return None


def _parse_xmltv(xml_bytes: bytes) -> list[dict]:
    """
    Parse an XMLTV XML document and return a list of programme dicts.

    Each dict has: title, description, category, rating, start_time, end_time,
    duration_minutes, channel_xmltv_id.
    """
    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError as exc:
        raise HTTPException(status_code=422, detail=f"Invalid XML: {exc}") from exc

    programmes: list[dict] = []
    for prog in root.iter("programme"):
        start_raw = prog.get("start", "")
        stop_raw = prog.get("stop", "")
        xmltv_channel_id = prog.get("channel", "")

        start = _parse_xmltv_dt(start_raw)
        stop = _parse_xmltv_dt(stop_raw)
        if start is None or stop is None:
            continue
        if stop <= start:
            continue

        duration_minutes = max(1, int((stop - start).total_seconds() / 60))

        title_el = prog.find("title")
        title = (title_el.text or "").strip() if title_el is not None else ""
        if not title:
            continue

        desc_el = prog.find("desc")
        description = (desc_el.text or "").strip() if desc_el is not None else None

        cat_el = prog.find("category")
        category = (cat_el.text or "").strip() if cat_el is not None else None

        rating_el = prog.find("rating/value")
        rating = (rating_el.text or "").strip() if rating_el is not None else None

        programmes.append({
            "title": title,
            "description": description or None,
            "category": category or None,
            "rating": rating or None,
            "start_time": start,
            "end_time": stop,
            "duration_minutes": duration_minutes,
            "channel_xmltv_id": xmltv_channel_id,
        })

    return programmes


# ─── Endpoints ────────────────────────────────────────────────────────────────

@router.get("/availability", response_model=list[uuid.UUID])
async def list_epg_availability(
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    result = await db.execute(
        select(EPGProgram.channel_id)
        .join(LiveStream, LiveStream.id == EPGProgram.channel_id)
        .where(
            EPGProgram.client_id == admin._client_id,
            LiveStream.client_id == admin._client_id,
            LiveStream.source == "external",
        )
        .distinct()
    )
    return list(result.scalars().all())


@router.get("/channels", response_model=list[dict])
async def list_epg_channels(
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    """Return internal channels and external channels with a saved XMLTV feed."""
    result = await db.execute(
        select(LiveStream).where(
            LiveStream.client_id == admin._client_id,
            or_(
                LiveStream.source.in_(["rtmp", "srt"]),
                and_(LiveStream.source == "external", LiveStream.epg_url.is_not(None)),
            ),
        ).order_by(LiveStream.title)
    )
    channels = result.scalars().all()
    return [
        {
            "id": str(c.id),
            "title": c.title,
            "slug": c.slug,
            "source": c.source,
            "epg_url": c.epg_url,
            "is_live": c.is_live,
            "stream_status": c.stream_status,
            "thumbnails": c.thumbnails,
        }
        for c in channels
    ]


@router.get("/{channel_id}/timeline")
async def get_epg_timeline(
    channel_id: uuid.UUID,
    date: str | None = None,
    days: int = Query(1, ge=1, le=7),
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    await _get_channel_or_404(channel_id, admin._client_id, db)
    from app.api.v1.public.router import _get_live_stream_epg

    return await _get_live_stream_epg(str(channel_id), date, days, db, client_id=admin._client_id, include_unpublished=True)


@router.get("/{channel_id}/programs", response_model=list[EPGProgramOut])
async def list_programs(
    channel_id: uuid.UUID,
    date: str | None = Query(None, description="Filter by date (YYYY-MM-DD). Omit to return all programs."),
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    """Return the saved loop cycle and schedule entries overlapping the requested day."""
    await _get_channel_or_404(channel_id, admin._client_id, db)

    q = select(EPGProgram).where(
        EPGProgram.channel_id == channel_id,
        EPGProgram.client_id == admin._client_id,
    )

    if date:
        try:
            day = datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="date must be YYYY-MM-DD") from exc
        next_day = day + timedelta(days=1)
        q = q.where(or_(
            EPGProgram.playout_mode == "loop",
            and_(EPGProgram.start_time < next_day, EPGProgram.end_time > day),
        ))

    q = q.order_by(EPGProgram.start_time, EPGProgram.sort_order)
    result = await db.execute(q)
    return result.scalars().all()


@router.post("/{channel_id}/programs", response_model=EPGProgramOut, status_code=status.HTTP_201_CREATED)
async def create_program(
    channel_id: uuid.UUID,
    payload: EPGProgramCreate,
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    """Create a new EPG program entry. end_time is auto-calculated from start_time + duration_minutes."""
    await _get_channel_or_404(channel_id, admin._client_id, db, for_update=True)
    programs = await _channel_programs(channel_id, admin._client_id, db)

    end_time = _calc_end_time(payload.start_time, payload.duration_minutes)

    resolved_video_id = await _resolve_video_id_or_422(payload.video_id, admin._client_id, db, partner_id=admin.content_partner_id)
    now = datetime.now(timezone.utc)
    before = _on_air_snapshot(programs, now)

    program = EPGProgram(
        id=uuid.uuid4(),
        client_id=admin._client_id,
        channel_id=channel_id,
        video_id=resolved_video_id,
        title=payload.title,
        description=payload.description,
        start_time=payload.start_time,
        end_time=end_time,
        duration_minutes=payload.duration_minutes,
        category=payload.category,
        rating=payload.rating,
        thumbnail_url=payload.thumbnail_url,
        sort_order=payload.sort_order,
        playout_mode=payload.playout_mode,
    )
    _ensure_on_air_unchanged(before, _on_air_snapshot([*programs, program], now))
    db.add(program)
    await db.commit()
    await db.refresh(program)
    return program


@router.put("/programs/{program_id}", response_model=EPGProgramOut)
async def update_program(
    program_id: uuid.UUID,
    payload: EPGProgramUpdate,
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    """Update a program. Re-calculates end_time whenever start_time or duration_minutes changes."""
    program = await _get_program_or_404(program_id, admin._client_id, db)
    await _get_channel_or_404(program.channel_id, admin._client_id, db, for_update=True)
    program = await _get_program_or_404(program_id, admin._client_id, db)
    programs = await _channel_programs(program.channel_id, admin._client_id, db)
    now = datetime.now(timezone.utc)

    data = payload.model_dump(exclude_unset=True)
    video_id = data.get("video_id", program.video_id)
    start_time = data.get("start_time", program.start_time)
    duration_minutes = data.get("duration_minutes", program.duration_minutes)
    playout_mode = data.get("playout_mode", program.playout_mode)
    if start_time is None or duration_minutes is None:
        raise HTTPException(status_code=422, detail="Program start and duration are required")
    end_time = _calc_end_time(start_time, duration_minutes)
    if "video_id" in data or (video_id and (playout_mode == "loop" or end_time > now)):
        await _resolve_video_id_or_422(video_id, admin._client_id, db, partner_id=admin.content_partner_id)
    now = datetime.now(timezone.utc)
    before = _on_air_snapshot(programs, now)
    for field, value in data.items():
        setattr(program, field, value)

    # Re-calculate end_time after any time/duration change
    program.end_time = end_time
    _ensure_on_air_unchanged(before, _on_air_snapshot(programs, now))

    await db.commit()
    await db.refresh(program)
    return program


@router.delete("/programs/{program_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_program(
    program_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    program = await _get_program_or_404(program_id, admin._client_id, db)
    await _get_channel_or_404(program.channel_id, admin._client_id, db, for_update=True)
    program = await _get_program_or_404(program_id, admin._client_id, db)
    programs = await _channel_programs(program.channel_id, admin._client_id, db)
    now = datetime.now(timezone.utc)
    _ensure_on_air_unchanged(
        _on_air_snapshot(programs, now),
        _on_air_snapshot([item for item in programs if item.id != program.id], now),
    )
    await db.delete(program)
    await db.commit()


@router.post("/{channel_id}/programs/reorder", response_model=list[EPGProgramOut])
async def reorder_programs(
    channel_id: uuid.UUID,
    items: Annotated[list[EPGReorderItem], Body()],
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    """
    Bulk update sort_order for drag-drop reordering.

    Also recalculates start_time / end_time to be contiguous based on the new order:
    each program's start_time becomes the previous program's end_time.
    """
    await _get_channel_or_404(channel_id, admin._client_id, db, for_update=True)
    programs = await _channel_programs(channel_id, admin._client_id, db)

    # Fetch all programs for this channel ordered by the incoming sort_order
    ids_in_order = [item.id for item in sorted(items, key=lambda x: x.sort_order)]
    result = await db.execute(
        select(EPGProgram).where(
            EPGProgram.channel_id == channel_id,
            EPGProgram.client_id == admin._client_id,
            EPGProgram.id.in_(ids_in_order),
        )
    )
    programs_by_id: dict[uuid.UUID, EPGProgram] = {p.id: p for p in result.scalars().all()}

    now = datetime.now(timezone.utc)
    planned_start: datetime | None = None
    video_ids: set[uuid.UUID] = set()
    for item in sorted(items, key=lambda value: value.sort_order):
        program = programs_by_id.get(item.id)
        if program is None:
            continue
        planned_start = _utc(program.start_time) if planned_start is None else planned_start
        planned_end = _calc_end_time(planned_start, program.duration_minutes)
        if program.video_id and (program.playout_mode == "loop" or planned_end > now):
            video_ids.add(program.video_id)
        planned_start = planned_end
    for video_id in sorted(video_ids, key=str):
        await _resolve_video_id_or_422(video_id, admin._client_id, db, partner_id=admin.content_partner_id)
    now = datetime.now(timezone.utc)
    before = _on_air_snapshot(programs, now)

    # Apply new sort_orders; chain start/end times sequentially
    current_time: datetime | None = None
    updated: list[EPGProgram] = []

    for item in sorted(items, key=lambda x: x.sort_order):
        prog = programs_by_id.get(item.id)
        if prog is None:
            continue
        prog.sort_order = item.sort_order

        if current_time is None:
            # Keep the first program's start_time as anchor
            current_time = prog.start_time
            if current_time.tzinfo is None:
                current_time = current_time.replace(tzinfo=timezone.utc)
        else:
            prog.start_time = current_time

        prog.end_time = _calc_end_time(prog.start_time, prog.duration_minutes)
        current_time = prog.end_time
        updated.append(prog)

    _ensure_on_air_unchanged(before, _on_air_snapshot(programs, now))
    await db.commit()
    for prog in updated:
        await db.refresh(prog)

    return updated


@router.post("/{channel_id}/import", response_model=EPGImportResult, status_code=status.HTTP_200_OK)
async def import_xmltv(
    channel_id: uuid.UUID,
    file: UploadFile | None = File(None, description="XMLTV-format XML file"),
    url: str | None = Form(None, description="Public HTTP(S) XMLTV feed URL"),
    replace: bool = Query(False, description="When true, delete all existing programs for this channel before importing"),
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    """
    Import EPG programs from exactly one multipart file or public HTTP(S) URL.

    - URL downloads are limited to 10 MB and 30 seconds; private addresses are blocked.
    - Parses <programme> elements from the XML.
    - If replace=true, clears existing programs only after validating the feed.
    - Imports all valid programmes regardless of the XMLTV channel id attribute
      (since you selected the target channel explicitly in the UI).
    """
    channel = await _get_channel_or_404(channel_id, admin._client_id, db)

    url = url.strip() if url else None
    if (file is None) == (not url):
        raise HTTPException(status_code=422, detail="Provide either an XMLTV file or URL, not both")
    if file is not None:
        if file.content_type and "xml" not in file.content_type and "text" not in file.content_type:
            raise HTTPException(status_code=422, detail="File must be an XML document")
        xml_bytes = await file.read(_XMLTV_MAX_BYTES + 1)
        if len(xml_bytes) > _XMLTV_MAX_BYTES:
            raise HTTPException(status_code=413, detail="File too large (max 10 MB)")
    else:
        assert url is not None
        xml_bytes = await _fetch_xmltv_url(url)

    programmes = _parse_xmltv(xml_bytes)
    if not programmes:
        raise HTTPException(status_code=422, detail="XMLTV feed contains no valid programmes")

    result = await db.execute(
        select(LiveStream).where(
            LiveStream.id == channel_id,
            LiveStream.client_id == admin._client_id,
        ).with_for_update().execution_options(populate_existing=True)
    )
    channel = result.scalar_one_or_none()
    if channel is None:
        raise HTTPException(status_code=404, detail="Channel not found")

    if replace:
        existing = await _channel_programs(channel_id, admin._client_id, db)
        _ensure_on_air_unchanged(_on_air_snapshot(existing, datetime.now(timezone.utc)), set())
        await db.execute(
            delete(EPGProgram).where(
                EPGProgram.channel_id == channel_id,
                EPGProgram.client_id == admin._client_id,
            )
        )

    db.add_all(_build_epg_programs(programmes, channel_id, admin._client_id))
    if url:
        channel.epg_url = url
    await db.commit()
    return EPGImportResult(imported=len(programmes), skipped=0, errors=[])


async def refresh_saved_xmltv(
    channel_id: uuid.UUID,
    client_id: uuid.UUID,
    db: AsyncSession,
    *,
    external_only: bool = False,
):
    channel = await _get_channel_or_404(channel_id, client_id, db)
    if not channel.epg_url:
        raise HTTPException(status_code=409, detail="This channel has no saved XMLTV URL")
    if external_only and channel.source != "external":
        raise HTTPException(status_code=409, detail="This channel is no longer an external feed")

    feed_url = channel.epg_url
    xml_bytes = await _fetch_xmltv_url(feed_url)
    programmes = _parse_xmltv(xml_bytes)
    if not programmes:
        raise HTTPException(status_code=422, detail="XMLTV feed contains no valid programmes; existing guide was kept")

    try:
        result = await db.execute(
            select(LiveStream).where(
                LiveStream.id == channel_id,
                LiveStream.client_id == client_id,
            ).with_for_update().execution_options(populate_existing=True)
        )
        current = result.scalar_one_or_none()
        if current is None or current.epg_url != feed_url or (external_only and current.source != "external"):
            raise HTTPException(status_code=409, detail="Channel or XMLTV URL changed during refresh; existing guide was kept")
        existing = await _channel_programs(channel_id, client_id, db)
        on_air = _on_air_snapshot(existing, datetime.now(timezone.utc))
        if on_air and any(program.playout_mode == "loop" for program in existing):
            _ensure_on_air_unchanged(on_air, set())
        protected = [program for program in existing if str(program.id) in {entry[0] for entry in on_air}]
        if protected:
            programmes = [programme for programme in programmes if not any(
                _utc(programme["start_time"]) < _utc(program.end_time)
                and _calc_end_time(programme["start_time"], programme["duration_minutes"]) > _utc(program.start_time)
                for program in protected
            )]
        delete_stmt = delete(EPGProgram).where(
            EPGProgram.channel_id == channel_id,
            EPGProgram.client_id == client_id,
        )
        if protected:
            delete_stmt = delete_stmt.where(EPGProgram.id.not_in([program.id for program in protected]))
        await db.execute(
            delete_stmt
        )
        db.add_all(_build_epg_programs(programmes, channel_id, client_id))
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    return EPGImportResult(imported=len(programmes), skipped=0, errors=[])


@router.post("/{channel_id}/refresh", response_model=EPGImportResult, status_code=status.HTTP_200_OK)
async def refresh_xmltv(
    channel_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    """Refresh a channel's stored XMLTV feed, replacing its schedule atomically."""
    return await refresh_saved_xmltv(channel_id, admin._client_id, db)


@router.post("/{channel_id}/schedule", response_model=list[EPGProgramOut], status_code=status.HTTP_200_OK)
async def save_schedule(
    channel_id: uuid.UUID,
    payload: EPGScheduleSave,
    db: AsyncSession = Depends(get_db),
    admin=Depends(get_current_client_admin),
):
    """
    Batch-save an entire schedule block for a channel.

    - Deletes all existing programs for the channel on the same calendar date as ``schedule_start``.
    - Creates all programs sequentially, each starting immediately after the previous ends.
    - Returns the saved programs in order.
    """
    await _get_channel_or_404(channel_id, admin._client_id, db, for_update=True)
    existing = await _channel_programs(channel_id, admin._client_id, db)

    start = payload.schedule_start
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)

    day_start = start.replace(hour=0, minute=0, second=0, microsecond=0)
    day_end = day_start + timedelta(days=1)
    replaced = [program for program in existing if payload.playout_mode == "loop" or (
        _utc(program.start_time) < day_end and _utc(program.end_time) > day_start
    )]
    existing_by_id = {program.id: program for program in replaced}
    submitted_ids = [item.id for item in payload.programs if item.id is not None]
    if len(set(submitted_ids)) != len(submitted_ids) or any(program_id not in existing_by_id for program_id in submitted_ids):
        raise HTTPException(status_code=422, detail="Invalid or duplicate program ID in schedule")
    video_ids = sorted({item.video_id for item in payload.programs if item.video_id}, key=str)
    for video_id in video_ids:
        await _resolve_video_id_or_422(video_id, admin._client_id, db, partner_id=admin.content_partner_id)
    now = datetime.now(timezone.utc)
    before = _on_air_snapshot(existing, now)
    saved: list[EPGProgram] = []
    current_time = start
    for idx, item in enumerate(payload.programs):
        end_time = _calc_end_time(current_time, item.duration_minutes)
        prog = existing_by_id[item.id] if item.id is not None else EPGProgram(
            id=uuid.uuid4(), client_id=admin._client_id, channel_id=channel_id,
        )
        prog.video_id = item.video_id
        prog.title = item.title
        prog.description = item.description
        prog.start_time = current_time
        prog.end_time = end_time
        prog.duration_minutes = item.duration_minutes
        prog.category = item.category
        prog.rating = item.rating
        prog.thumbnail_url = item.thumbnail_url
        prog.sort_order = idx
        prog.playout_mode = payload.playout_mode
        saved.append(prog)
        current_time = end_time

    removed = [program for program in replaced if program.id not in submitted_ids]
    retained = [program for program in existing if program not in replaced]
    _ensure_on_air_unchanged(before, _on_air_snapshot([*retained, *saved], now))
    for program in removed:
        await db.delete(program)
    for program in saved:
        if program.id not in existing_by_id:
            db.add(program)
    await db.commit()
    for prog in saved:
        await db.refresh(prog)

    return saved
