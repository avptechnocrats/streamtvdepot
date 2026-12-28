"use client";

/**
 * EpgGuide — JioTV-style Electronic Program Guide
 *
 * Layout:
 *   ┌──────────────────────────────────────────────────────────┐
 *   │  [◄ Prev]  10:00  11:00  12:00  13:00  [Next ►]         │  ← sticky header
 *   ├─────────────┬────────────────────────────────────────────┤
 *   │ [thumb] Ch1 │ ▓▓▓▓▓▓News(30m)▓▓▓▓▓ Sports Today (60m)  │
 *   ├─────────────┼────────────────────────────────────────────┤
 *   │ [thumb] Ch2 │ ▓▓▓▓▓▓▓▓▓▓▓ Movie (90m) ▓▓▓▓▓▓▓▓▓▓▓▓▓▓  │
 *   └─────────────┴────────────────────────────────────────────┘
 */

import { useRef, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Tv, Clock, RefreshCw } from "lucide-react";
import { useQueries, useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { getChannelEpg, listEpgChannels, type EpgChannel, type EpgProgram } from "@/lib/services";
import { Skeleton } from "@/components/ui/skeleton";

// ─── Constants ────────────────────────────────────────────────────────────────

/** Pixels per minute in the timeline */
const MIN_PX = 4;
/** How many hours of schedule the guide exposes for horizontal dragging */
const WINDOW_HOURS = 24;
/** Fixed width of the channel name column (px) */
const CHANNEL_COL = 160;
const SLOT_MINUTES = 30;
const SLOT_MS = SLOT_MINUTES * 60_000;

function toMinutes(date: Date): number {
    return date.getHours() * 60 + date.getMinutes();
}

function roundDownToSlot(date: Date): Date {
    const d = new Date(date);
    d.setMinutes(Math.floor(d.getMinutes() / SLOT_MINUTES) * SLOT_MINUTES, 0, 0);
    return d;
}

function formatHHMM(date: Date): string {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatDateKey(d: Date): string {
    return d.toISOString().slice(0, 10); // YYYY-MM-DD
}

function scheduleGaps(programs: EpgProgram[], windowStartMs: number, windowEndMs: number) {
    const intervals = programs.map((program) => ({
        start: Math.max(Date.parse(program.start_time), windowStartMs),
        end: Math.min(Date.parse(program.end_time), windowEndMs),
    })).filter((interval) => interval.end > interval.start).sort((first, second) => first.start - second.start);
    const gaps: { start: number; end: number }[] = [];
    let cursor = windowStartMs;
    function addGap(start: number, end: number) {
        while (start < end) {
            const nextSlot = windowStartMs + (Math.floor((start - windowStartMs) / SLOT_MS) + 1) * SLOT_MS;
            const gapEnd = Math.min(end, nextSlot);
            gaps.push({ start, end: gapEnd });
            start = gapEnd;
        }
    }
    for (const interval of intervals) {
        if (interval.start > cursor) addGap(cursor, interval.start);
        cursor = Math.max(cursor, interval.end);
    }
    if (cursor < windowEndMs) addGap(cursor, windowEndMs);
    return gaps;
}

// ─── Program pill ─────────────────────────────────────────────────────────────

interface ProgramPillProps {
    prog: EpgProgram;
    windowStartMs: number;   // ms timestamp of window start
    windowEndMs: number;     // ms timestamp of window end
    nowMs: number;
}

function ProgramPill({ prog, windowStartMs, windowEndMs, nowMs }: ProgramPillProps) {
    const startMs = new Date(prog.start_time).getTime();
    const endMs = new Date(prog.end_time).getTime();

    // Clamp to window
    const visibleStartMs = Math.max(startMs, windowStartMs);
    const visibleEndMs = Math.min(endMs, windowEndMs);
    if (visibleEndMs <= visibleStartMs) return null;

    const leftPx = ((visibleStartMs - windowStartMs) / 60_000) * MIN_PX;
    const widthPx = Math.max(((visibleEndMs - visibleStartMs) / 60_000) * MIN_PX - 2, 8);

    const isCurrent = startMs <= nowMs && endMs > nowMs;
    const isPast = endMs <= nowMs;
    const progressPct = isCurrent
        ? Math.min(100, ((nowMs - startMs) / (endMs - startMs)) * 100)
        : 0;

    return (
        <div
            className={`absolute top-1 bottom-1 rounded overflow-hidden flex flex-col justify-center px-2 text-xs select-none border transition-colors cursor-default group/pill
                ${isCurrent
                    ? "bg-primary/20 border-primary/60 text-foreground"
                    : isPast
                        ? "bg-muted/40 border-border/30 text-muted-foreground"
                        : "bg-secondary/60 border-border/40 text-foreground hover:bg-secondary"
                }`}
            style={{ left: leftPx, width: widthPx }}
            title={`${prog.title}${prog.description ? `\n${prog.description}` : ""}\n${formatHHMM(new Date(prog.start_time))} – ${formatHHMM(new Date(prog.end_time))}`}
        >
            {/* Progress bar for current program */}
            {isCurrent && (
                <div
                    className="absolute top-0 left-0 bottom-0 bg-primary/25 rounded pointer-events-none"
                    style={{ width: `${progressPct}%` }}
                />
            )}

            {widthPx > 40 && (
                <span className="relative truncate font-medium leading-tight">
                    {isCurrent && (
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-primary animate-pulse mr-1 align-middle" />
                    )}
                    {prog.title}
                </span>
            )}
            {widthPx > 80 && (
                <span className="relative text-[10px] opacity-60 truncate mt-0.5">
                    {formatHHMM(new Date(prog.start_time))} · {prog.duration_minutes}m
                    {prog.category && ` · ${prog.category}`}
                </span>
            )}

            {/* Tooltip on hover for narrow pills */}
            {widthPx <= 40 && (
                <span className="absolute left-full top-1/2 -translate-y-1/2 ml-2 z-50 hidden group-hover/pill:block bg-popover border border-border rounded px-2 py-1 text-xs whitespace-nowrap shadow-lg pointer-events-none">
                    {prog.title} · {formatHHMM(new Date(prog.start_time))} – {formatHHMM(new Date(prog.end_time))}
                </span>
            )}
        </div>
    );
}

// ─── Channel row ─────────────────────────────────────────────────────────────

interface ChannelRowProps {
    channel: EpgChannel;
    programs: EpgProgram[];
    windowStartMs: number;
    windowEndMs: number;
    nowMs: number;
    loading: boolean;
    failed: boolean;
    onRetry: () => void;
}

function ChannelRow({ channel, programs, windowStartMs, windowEndMs, nowMs, loading, failed, onRetry }: ChannelRowProps) {
    const [failedThumbs, setFailedThumbs] = useState<string[]>([]);
    const thumb = [channel.thumbnails.square, channel.thumbnails.wide, channel.thumbnails.portrait, channel.thumbnails.banner]
        .find(url => url && !failedThumbs.includes(url));

    const nowProg = programs.find(
        (p) => new Date(p.start_time).getTime() <= nowMs && new Date(p.end_time).getTime() > nowMs,
    );

    const gaps = scheduleGaps(loading || failed ? [] : programs, windowStartMs, windowEndMs);

    return (
        <div data-epg-channel={channel.id} className="flex border-b border-border/30 hover:bg-surface-hover/30 transition-colors">
            {/* Channel info cell — navigates directly to the channel page */}
            <Link
                href={`/tv-shows/${channel.id}?play=true`}
                onPointerDown={(event) => event.stopPropagation()}
                className="sticky left-0 z-30 flex-shrink-0 flex items-center gap-2 border-r border-border bg-secondary px-3 py-2 text-left hover:bg-muted transition-colors"
                style={{ width: CHANNEL_COL }}
            >
                {thumb ? (
                    <img
                        src={thumb}
                        alt={channel.title}
                        className="w-9 h-9 rounded object-contain bg-secondary flex-shrink-0"
                        loading="lazy"
                        onError={() => setFailedThumbs(previous => [...previous, thumb])}
                    />
                ) : (
                    <div className="w-9 h-9 rounded bg-secondary flex items-center justify-center flex-shrink-0">
                        <Tv size={16} className="text-muted-foreground" />
                    </div>
                )}
                <div className="min-w-0">
                    <p className="text-xs font-semibold truncate text-foreground">{channel.title}</p>
                    {channel.is_live && (
                        <span className="flex items-center gap-0.5 text-[10px] text-red-400 font-medium">
                            <span className="w-1 h-1 rounded-full bg-red-400 animate-pulse" />
                            LIVE
                        </span>
                    )}
                    {!channel.is_live && nowProg && (
                        <p className="text-[10px] text-muted-foreground truncate">{nowProg.title}</p>
                    )}
                </div>
            </Link>

            {/* Program timeline cell */}
            <div
                className="flex-1 relative overflow-hidden"
                style={{ height: 56 }}
                aria-busy={loading}
            >
                {loading && <span role="status" className="sr-only">Loading schedule for {channel.title}</span>}
                {failed && <button
                    type="button"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={onRetry}
                    className="absolute left-2 top-2 z-20 flex h-9 items-center gap-2 rounded border border-border bg-card px-3 text-xs text-muted-foreground"
                    aria-label={`Retry schedule for ${channel.title}`}
                    title={`Retry schedule for ${channel.title}`}
                ><RefreshCw size={14} /> Retry</button>}
                {gaps.map((gap) => (
                    <div
                        key={gap.start}
                        data-epg-slot={loading ? "loading" : failed ? "error" : "empty"}
                        className="absolute top-1 bottom-1 flex items-center overflow-hidden rounded border border-border/30 px-2 text-xs text-muted-foreground"
                        style={{ left: (gap.start - windowStartMs) / 60_000 * MIN_PX, width: Math.max(0, (gap.end - gap.start) / 60_000 * MIN_PX - 2) }}
                        title={loading ? "Loading schedule..." : failed ? "Schedule unavailable" : "No programme info"}
                    >
                        {loading ? <div className="w-full space-y-2" aria-hidden="true">
                            <Skeleton className="h-2 w-4/5 bg-muted-foreground/20 motion-reduce:animate-none" />
                            <Skeleton className="h-1.5 w-1/2 bg-muted-foreground/15 motion-reduce:animate-none" />
                        </div> : <span className="truncate">{failed ? "Unavailable" : "No info"}</span>}
                    </div>
                ))}
                {programs.map((prog) => (
                    <ProgramPill
                        key={`${prog.id}-${prog.start_time}`}
                        prog={prog}
                        windowStartMs={windowStartMs}
                        windowEndMs={windowEndMs}
                        nowMs={nowMs}
                    />
                ))}
            </div>
        </div>
    );
}

// ─── Time header ──────────────────────────────────────────────────────────────

function TimeHeader({ windowStartMs, windowHours }: { windowStartMs: number; windowHours: number }) {
    const ticks = Array.from({ length: windowHours * 60 / SLOT_MINUTES + 1 }, (_, index) => {
        const ms = windowStartMs + index * SLOT_MS;
        return { ms, label: formatHHMM(new Date(ms)) };
    });

    return (
        <div className="flex-1 relative" style={{ height: 28 }}>
            {ticks.map(({ ms, label }) => {
                const leftPx = ((ms - windowStartMs) / 60_000) * MIN_PX;
                return (
                    <div
                        key={ms}
                        className="absolute top-0 flex items-center gap-1 text-xs text-muted-foreground"
                        style={{ left: leftPx }}
                    >
                        <div className="w-px h-3 bg-border/60" />
                        <span>{label}</span>
                    </div>
                );
            })}
        </div>
    );
}

// ─── Current time indicator ───────────────────────────────────────────────────

function NowLine({ windowStartMs, windowEndMs, nowMs }: { windowStartMs: number; windowEndMs: number; nowMs: number }) {
    if (nowMs < windowStartMs || nowMs > windowEndMs) return null;
    const leftPx = ((nowMs - windowStartMs) / 60_000) * MIN_PX;
    return (
        <div
            className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-10 pointer-events-none"
            style={{ left: leftPx }}
        >
            <div className="absolute -top-1 -left-1 w-2.5 h-2.5 rounded-full bg-red-500" />
        </div>
    );
}

// ─── Main Guide ───────────────────────────────────────────────────────────────

interface EpgGuideProps {
    channels?: EpgChannel[];
    embedded?: boolean;
}

export default function EpgGuide({ channels, embedded = false }: EpgGuideProps) {
    const [now, setNow] = useState(() => new Date());
    const [windowStart, setWindowStart] = useState(() => roundDownToSlot(new Date()));
    const [isDragging, setIsDragging] = useState(false);
    const [visibleChannelIds, setVisibleChannelIds] = useState<Set<string>>(() => new Set());
    const gridRef = useRef<HTMLDivElement>(null);
    const timeHeaderRef = useRef<HTMLDivElement>(null);
    const dragStartX = useRef(0);
    const dragStartScrollLeft = useRef(0);
    const didDrag = useRef(false);

    // Keep "now" updated every minute
    useEffect(() => {
        const t = setInterval(() => setNow(new Date()), 60_000);
        return () => clearInterval(t);
    }, []);

    const windowStartMs = windowStart.getTime();
    const windowHours = WINDOW_HOURS;
    const windowEndMs = windowStartMs + windowHours * 3_600_000;
    const nowMs = now.getTime();

    // Derive date string from window start for EPG fetching
    const dateKey = useMemo(() => formatDateKey(windowStart), [windowStart]);
    const channelList = useQuery({
        queryKey: ["epg-channels", dateKey, 2],
        queryFn: ({ signal }) => listEpgChannels(dateKey, 2, signal),
        staleTime: 60_000,
        refetchInterval: 60_000,
        retry: 1,
    });
    const queryChannels = useMemo(() => (channelList.data ?? [])
        .filter(channel => !channels || channels.some(candidate => candidate.id === channel.id))
        .sort((first, second) =>
        Number(second.source === "rtmp" || second.source === "srt") - Number(first.source === "rtmp" || first.source === "srt"),
    ), [channelList.data, channels]);

    const epgQueries = useQueries({
        queries: queryChannels.map((ch) => ({
            queryKey: ["epg", ch.id, dateKey, 2],
            queryFn: ({ signal }: { signal: AbortSignal }) => getChannelEpg(ch.id, dateKey, 2, signal),
            enabled: visibleChannelIds.has(ch.id),
            staleTime: 60_000,
            refetchInterval: 60_000,
            retry: 1,
        })),
    });

    const isLoading = channelList.isFetching || epgQueries.some((q) => q.isFetching);
    const showInitialSkeleton = channelList.isPending;
    const hasErrors = channelList.isError || epgQueries.some((query) => query.isError);

    useEffect(() => {
        if (!gridRef.current) return;
        const observer = new IntersectionObserver(entries => {
            const ids = entries.filter(entry => entry.isIntersecting)
                .map(entry => (entry.target as HTMLElement).dataset.epgChannel!);
            if (ids.length === 0) return;
            setVisibleChannelIds(previous => {
                if (ids.every(id => previous.has(id))) return previous;
                return new Set([...previous, ...ids]);
            });
        }, { rootMargin: "400px 0px" });
        gridRef.current.querySelectorAll("[data-epg-channel]").forEach(row => observer.observe(row));
        return () => observer.disconnect();
    }, [queryChannels]);

    const queriesByChannel = new Map(queryChannels.map((channel, index) => [channel.id, epgQueries[index]]));
    const guideChannels = queryChannels.map((channel) => {
        const query = queriesByChannel.get(channel.id);
        const programs = query?.data?.programs ?? [];
        const loading = query?.isPending ?? true;
        const failed = !!query?.isError && !query.data;
        return { channel, programs, loading, failed };
    });

    function shiftWindow(hours: number) {
        setWindowStart((prev) => {
            const next = new Date(prev.getTime() + hours * 3_600_000);
            // Don't go before midnight of the current day
            const midnight = new Date(now);
            midnight.setHours(0, 0, 0, 0);
            if (next < midnight) return prev;
            return next;
        });
    }

    function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
        if (event.button !== 0) return;
        const grid = event.currentTarget;
        dragStartX.current = event.clientX;
        dragStartScrollLeft.current = grid.scrollLeft;
        didDrag.current = false;
        setIsDragging(true);
        grid.setPointerCapture(event.pointerId);
    }

    function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
        if (!isDragging) return;
        const grid = event.currentTarget;
        const distance = event.clientX - dragStartX.current;
        if (Math.abs(distance) > 4) didDrag.current = true;
        event.preventDefault();
        grid.scrollTo({
            left: dragStartScrollLeft.current - distance,
            behavior: "auto",
        });
    }

    function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
        if (!isDragging) return;
        const grid = event.currentTarget;
        setIsDragging(false);
        grid.releasePointerCapture(event.pointerId);
    }

    function handleGridClick(event: React.MouseEvent<HTMLDivElement>) {
        if (!didDrag.current) return;
        event.preventDefault();
        event.stopPropagation();
        didDrag.current = false;
    }

    function handleGridScroll(event: React.UIEvent<HTMLDivElement>) {
        if (timeHeaderRef.current) {
            timeHeaderRef.current.scrollLeft = event.currentTarget.scrollLeft;
        }
    }

    // Scroll the grid so the current time is in view when component mounts
    useEffect(() => {
        if (!gridRef.current) return;
        const offsetMs = nowMs - windowStartMs;
        if (offsetMs > 0) {
            const scrollLeft = (offsetMs / 60_000) * MIN_PX - 80;
            gridRef.current.scrollLeft = Math.max(0, scrollLeft);
            if (timeHeaderRef.current) {
                timeHeaderRef.current.scrollLeft = gridRef.current.scrollLeft;
            }
        }
    }, [showInitialSkeleton]); // eslint-disable-line react-hooks/exhaustive-deps

    const windowTotalPx = windowHours * 60 * MIN_PX;

    return (
        <section className={`w-full min-w-0 ${embedded ? "mt-0 mb-0" : "mt-8 mb-12 px-4 lg:px-8"}`}>
            {/* Section header */}
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                    <Clock size={18} className="text-primary" />
                    <h2 className="text-xl font-semibold text-foreground">TV Guide</h2>
                    <span className="text-xs text-muted-foreground ml-2">
                        {now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}
                    </span>
                </div>
                <div className="flex items-center gap-2">
                    {isLoading && <RefreshCw size={14} className="text-muted-foreground animate-spin" />}
                    {hasErrors && <button
                        onClick={() => {
                            if (channelList.isError) void channelList.refetch();
                            epgQueries.forEach((query) => { if (query.isError) void query.refetch(); });
                        }}
                        className="p-1.5 rounded-md border border-border/50 text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors"
                        aria-label="Retry unavailable schedules"
                        title="Retry unavailable schedules"
                    >
                        <RefreshCw size={16} />
                    </button>}
                    <button
                        onClick={() => shiftWindow(-0.5)}
                        className="p-1.5 rounded-md border border-border/50 text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors"
                        aria-label="Earlier"
                    >
                        <ChevronLeft size={16} />
                    </button>
                    <button
                        onClick={() => {
                            const current = new Date();
                            const start = roundDownToSlot(current);
                            setWindowStart(start);
                            if (gridRef.current) {
                                gridRef.current.scrollLeft = Math.max(0, (current.getTime() - start.getTime()) / 60_000 * MIN_PX - 80);
                                if (timeHeaderRef.current) timeHeaderRef.current.scrollLeft = gridRef.current.scrollLeft;
                            }
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-md border border-border/50 text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors"
                    >
                        Now
                    </button>
                    <button
                        onClick={() => shiftWindow(0.5)}
                        className="p-1.5 rounded-md border border-border/50 text-muted-foreground hover:text-foreground hover:bg-surface-hover transition-colors"
                        aria-label="Later"
                    >
                        <ChevronRight size={16} />
                    </button>
                </div>
            </div>

            {/* Guide container */}
            <div className="border border-border/40 overflow-hidden bg-card">
                {/* Sticky top row: empty channel col + time header */}
                <div className="flex border-b border-border/50 bg-card sticky top-0 z-10">
                    {/* Empty channel name column header */}
                    <div
                        className="flex-shrink-0 flex items-center px-3 text-xs font-medium text-muted-foreground bg-secondary border-r border-border"
                        style={{ width: CHANNEL_COL, height: 28 }}
                    >
                        Channel
                    </div>

                    {/* Time ticks — scrollable container synced with grid */}
                    <div
                        ref={timeHeaderRef}
                        className="flex-1 overflow-hidden"
                        style={{ minWidth: 0 }}
                    >
                        <div style={{ width: windowTotalPx, position: "relative", height: 28 }}>
                            <TimeHeader windowStartMs={windowStartMs} windowHours={windowHours} />
                        </div>
                    </div>
                </div>

                {/* Channel rows */}
                <div className="relative">
                    {showInitialSkeleton ? (
                        <div role="status" aria-label="Loading TV guide" className="w-full" aria-busy="true">
                            {Array.from({ length: 3 }, (_, row) => (
                                <div key={row} className="flex h-14 items-center gap-3 border-b border-border/30 px-3" aria-hidden="true">
                                    <Skeleton className="h-9 w-9 flex-shrink-0 motion-reduce:animate-none" />
                                    <Skeleton className="h-3 w-24 flex-shrink-0 motion-reduce:animate-none" />
                                    <Skeleton className="h-10 flex-1 motion-reduce:animate-none" />
                                </div>
                            ))}
                        </div>
                    ) : guideChannels.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-16 text-muted-foreground gap-3">
                            <Tv size={40} className="opacity-30" />
                            <p className="text-sm">{hasErrors ? "Unable to load TV guide" : "No channels with EPG available for this period"}</p>
                        </div>
                    ) : (
                        <div
                            ref={gridRef}
                            className={`scrollbar-hide overflow-x-auto select-none ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
                            onPointerDown={handlePointerDown}
                            onPointerMove={handlePointerMove}
                            onPointerUp={handlePointerUp}
                            onPointerCancel={handlePointerUp}
                            onClick={handleGridClick}
                            onScroll={handleGridScroll}
                            style={{
                                scrollBehavior: isDragging ? "auto" : "smooth",
                                touchAction: "pan-x",
                            }}
                        >
                            {/* Relative container so NowLine can span all rows */}
                            <div
                                style={{
                                    minWidth: CHANNEL_COL + windowTotalPx,
                                    position: "relative",
                                }}
                            >
                                {guideChannels.map(({ channel, programs, loading, failed }) => {
                                    return (
                                        <ChannelRow
                                            key={channel.id}
                                            channel={channel}
                                            programs={programs}
                                            windowStartMs={windowStartMs}
                                            windowEndMs={windowEndMs}
                                            nowMs={nowMs}
                                            loading={loading}
                                            failed={failed}
                                            onRetry={() => { void queriesByChannel.get(channel.id)?.refetch(); }}
                                        />
                                    );
                                })}

                                <div
                                    className="absolute top-0 bottom-0 overflow-hidden pointer-events-none"
                                    style={{ left: CHANNEL_COL, right: 0 }}
                                >
                                    <NowLine
                                        windowStartMs={windowStartMs}
                                        windowEndMs={windowEndMs}
                                        nowMs={nowMs}
                                    />
                                </div>
                            </div>
                        </div>
                    )}
                </div>


            </div>

            <p className="mt-2 text-xs text-muted-foreground text-right">
                All times shown in your local timezone
            </p>
        </section>
    );
}
