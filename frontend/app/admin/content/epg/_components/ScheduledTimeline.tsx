"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock, Loader2, RefreshCw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { listEPGTimeline } from "@/lib/api";

function utcDateForLocalDay(day: string): string {
    return new Date(`${day}T00:00:00`).toISOString().slice(0, 10);
}

function remainingTime(milliseconds: number): string {
    const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
    return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export default function ScheduledTimeline({ channelId, expanded, showSummary = true }: { channelId: string; expanded: boolean; showSummary?: boolean }) {
    const [now, setNow] = useState(() => Date.now());
    const today = format(new Date(now), "yyyy-MM-dd");
    const [selectedDate, setSelectedDate] = useState<string | null>(null);
    const day = selectedDate ?? today;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const scrollRef = useRef<HTMLDivElement>(null);
    const activeRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);

    const queryOptions = (date: string) => ({
        queryKey: ["admin-epg-timeline", channelId, utcDateForLocalDay(date)],
        queryFn: () => listEPGTimeline(channelId, utcDateForLocalDay(date)),
        refetchInterval: 15_000,
        staleTime: 10_000,
        retry: 1,
    });
    const currentQuery = useQuery(queryOptions(today));
    const timelineQuery = useQuery({ ...queryOptions(day), enabled: expanded });
    const currentPrograms = [...(currentQuery.data ?? [])].sort((first, second) => Date.parse(first.start_time) - Date.parse(second.start_time));
    const current = currentPrograms.find((program) => Date.parse(program.start_time) <= now && Date.parse(program.end_time) > now);
    const next = currentPrograms.find((program) => Date.parse(program.start_time) >= (current ? Date.parse(current.end_time) : now));
    const progress = current ? Math.max(0, Math.min(100, (now - Date.parse(current.start_time)) / (Date.parse(current.end_time) - Date.parse(current.start_time)) * 100)) : 0;
    const dayStart = new Date(`${day}T00:00:00`).getTime();
    const dayEnd = addDays(new Date(dayStart), 1).getTime();
    const programs = [...(timelineQuery.data ?? [])]
        .filter((program) => Date.parse(program.start_time) < dayEnd && Date.parse(program.end_time) > dayStart)
        .sort((first, second) => Date.parse(first.start_time) - Date.parse(second.start_time));
    const currentKey = current ? `${current.id}-${current.start_time}` : null;

    function scrollToCurrent() {
        const container = scrollRef.current;
        const active = activeRef.current;
        if (container && active) container.scrollTop += active.getBoundingClientRect().top - container.getBoundingClientRect().top - container.clientHeight / 3;
    }

    useEffect(() => {
        if (expanded && day === today) scrollToCurrent();
    }, [expanded, day, today, currentKey]);

    return (
        <section aria-label={expanded ? "Saved programme timeline" : "Scheduled now and next"} className={`min-h-0 flex flex-col ${expanded ? "flex-1" : "shrink-0"}`}>
            {showSummary && <div className="grid grid-cols-1 sm:grid-cols-2 border-b border-border bg-card">
                <div className="min-w-0 px-5 py-3">
                    <p className="text-xs font-semibold text-primary">Scheduled Now</p>
                    {currentQuery.isPending ? <p role="status" className="mt-1 text-sm text-muted-foreground">Loading schedule...</p> : currentQuery.isError ? (
                        <p role="alert" className="mt-1 text-sm text-red-400">Current schedule unavailable</p>
                    ) : <>
                        <p className="mt-1 truncate text-sm font-semibold text-foreground">{current?.title ?? "No programme scheduled"}</p>
                        {current && <>
                            <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                                <span>{format(new Date(current.start_time), "HH:mm:ss")} - {format(new Date(current.end_time), "HH:mm:ss")}</span>
                                <span>{remainingTime(now - Date.parse(current.start_time))} elapsed</span>
                                <span>{remainingTime(Date.parse(current.end_time) - now)} remaining</span>
                            </div>
                            <div role="progressbar" aria-label="Scheduled programme progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} className="mt-2 h-1 overflow-hidden rounded-full bg-secondary">
                                <div className="h-full bg-primary" style={{ width: `${progress}%` }} />
                            </div>
                        </>}
                    </>}
                </div>
                <div className="min-w-0 border-t sm:border-t-0 sm:border-l border-border px-5 py-3">
                    <p className="text-xs font-semibold text-muted-foreground">Scheduled Next</p>
                    <p className="mt-1 truncate text-sm font-semibold text-foreground">{currentQuery.isPending ? "Loading schedule..." : currentQuery.isError ? "Schedule unavailable" : next?.title ?? "No upcoming programme"}</p>
                    {next && !currentQuery.isError && <p className="mt-1 text-xs text-muted-foreground">{format(new Date(next.start_time), "EEE d MMM, HH:mm:ss")} - {format(new Date(next.end_time), "HH:mm:ss")}</p>}
                </div>
            </div>}
            {expanded && <>
                <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
                    <button type="button" aria-label="Previous timeline day" title="Previous day" onClick={() => setSelectedDate(format(addDays(new Date(dayStart), -1), "yyyy-MM-dd"))} className="flex h-8 w-8 items-center justify-center rounded-md border border-border hover:bg-secondary"><ChevronLeft size={15} /></button>
                    <div className="relative">
                        <Input aria-label="Timeline date" type="date" value={day} onChange={(event) => { if (event.target.value) setSelectedDate(event.target.value); }} className="h-8 w-40 pr-8 [&::-webkit-calendar-picker-indicator]:opacity-0" />
                        <CalendarDays size={15} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-primary" />
                    </div>
                    <button type="button" aria-label="Next timeline day" title="Next day" onClick={() => setSelectedDate(format(addDays(new Date(dayStart), 1), "yyyy-MM-dd"))} className="flex h-8 w-8 items-center justify-center rounded-md border border-border hover:bg-secondary"><ChevronRight size={15} /></button>
                    <button type="button" onClick={() => { setSelectedDate(null); scrollToCurrent(); }} className="h-8 rounded-md border border-border px-3 text-xs font-medium hover:bg-secondary">Now</button>
                    <button type="button" aria-label="Refresh timeline" title="Refresh timeline" disabled={timelineQuery.isFetching} onClick={() => { void timelineQuery.refetch(); if (day !== today) void currentQuery.refetch(); }} className="flex h-8 w-8 items-center justify-center rounded-md border border-border hover:bg-secondary disabled:opacity-50"><RefreshCw size={14} className={timelineQuery.isFetching ? "animate-spin" : ""} /></button>
                    <span className="sm:ml-auto flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"><Clock size={12} className="shrink-0 text-amber-600 dark:text-amber-400" />{format(new Date(now), "HH:mm:ss")} · {timezone}</span>
                </div>
                <div className="flex flex-wrap justify-between gap-2 border-b border-border px-5 py-2 text-xs text-muted-foreground">
                    <span>{format(new Date(dayStart), "EEEE, d MMM yyyy")} · {programs.length} programme{programs.length !== 1 ? "s" : ""}</span>
                    <span>{timelineQuery.dataUpdatedAt > 0 ? `Updated ${format(new Date(timelineQuery.dataUpdatedAt), "HH:mm:ss")}` : ""}</span>
                </div>
                <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto scrollbar-themed">
                    {timelineQuery.isPending ? <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"><Loader2 size={16} className="animate-spin" />Loading timeline...</div> : timelineQuery.isError ? (
                        <div role="alert" className="flex items-center justify-center gap-2 px-5 py-16 text-sm text-red-400"><AlertTriangle size={16} />Unable to load the saved timeline. Try refreshing.</div>
                    ) : programs.length === 0 ? <p className="py-16 text-center text-sm text-muted-foreground">No programmes scheduled for this day.</p> : programs.map((program) => {
                        const start = Date.parse(program.start_time);
                        const end = Date.parse(program.end_time);
                        const active = start <= now && end > now;
                        const finished = end <= now;
                        return <div key={`${program.id}-${program.start_time}`} ref={active ? activeRef : undefined} data-current-program={active || undefined} className={`grid grid-cols-[80px_minmax(0,1fr)] items-center gap-3 border-b border-border px-4 py-3 ${active ? "border-l-4 border-l-primary bg-primary/5" : "border-l-4 border-l-transparent"}`}>
                            <div className="text-xs font-mono text-muted-foreground">
                                <p>{format(new Date(start), start < dayStart ? "d MMM HH:mm:ss" : "HH:mm:ss")}</p>
                                <p className="mt-1">{format(new Date(end), end >= dayEnd ? "d MMM HH:mm:ss" : "HH:mm:ss")}</p>
                            </div>
                            <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-foreground" title={program.title}>{program.title}</p>
                                <p className="mt-1 text-xs text-muted-foreground">{program.duration_minutes}m · {program.playout_mode === "loop" ? "Loop" : "Schedule"}{program.category ? ` · ${program.category}` : ""}</p>
                            </div>
                            {!active && <span className={`col-start-2 inline-flex w-fit items-center gap-1 rounded px-2 py-0.5 text-xs font-medium ${finished ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-amber-500/10 text-amber-700 dark:text-amber-400"}`}>{finished ? <CheckCircle2 size={12} aria-hidden="true" className="shrink-0" /> : <Clock size={12} aria-hidden="true" className="shrink-0" />}{finished ? "Completed" : "Upcoming"}</span>}
                        </div>;
                    })}
                </div>
            </>}
        </section>
    );
}