"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { ChevronRight, CalendarDays, Tv2, AlertTriangle, Search, Radio, Globe } from "lucide-react";
import { listEPGAvailability, listEPGChannels, type EPGChannelSummary } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function ChannelLogo({ channel }: { channel: EPGChannelSummary }) {
    const [failed, setFailed] = useState(false);
    const thumb = channel.thumbnails?.square || channel.thumbnails?.wide || channel.thumbnails?.banner || channel.thumbnails?.portrait;
    return thumb && !failed ? (
        <img src={thumb} alt={channel.title} onError={() => setFailed(true)} className={`w-full h-full ${channel.thumbnails?.square ? "object-cover" : "object-contain"}`} />
    ) : <Tv2 size={24} className="text-muted-foreground/40" />;
}

function StatusDot({ status }: { status: string }) {
    if (status === "live") return <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />;
    if (status === "error") return <span className="inline-block w-2 h-2 rounded-full bg-red-400" />;
    return <span className="inline-block w-2 h-2 rounded-full bg-muted-foreground/40" />;
}

export default function EPGPage() {
    const [source, setSource] = useState("rtmp");
    const [search, setSearch] = useState("");
    const searchTerm = search.trim();
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const { data: channels = [], isPending, error: queryError } = useQuery({
        queryKey: ["epg-channels", debouncedSearch],
        queryFn: () => listEPGChannels(debouncedSearch),
    });
    const { data: epgChannels, isError: epgAvailabilityError } = useQuery({
        queryKey: ["epg-availability"],
        queryFn: listEPGAvailability,
        enabled: source === "external",
    });
    const loading = isPending || searchTerm !== debouncedSearch;
    const error = queryError ? queryError.message || "Failed to load channels" : null;
    const filteredChannels = channels.filter((channel) => channel.source === source);
    const sourceLabel = source === "rtmp" ? "RTMP" : "HLS";

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(searchTerm), 300);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    return (
        <div className="space-y-6 p-4 sm:p-6">
            {/* Header */}
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <h1 className="flex items-center gap-2 text-xl font-bold text-foreground">
                        <CalendarDays size={20} className="text-primary" />
                        EPG — Electronic Program Guide
                    </h1>
                    <p className="mt-1 text-sm text-muted-foreground">Channel schedules</p>
                </div>
                <Link href="/admin/content/live-tv" className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary">
                    <Tv2 size={15} className="text-primary" /> Live TV
                </Link>
            </div>

            <Tabs value={source} onValueChange={setSource} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                    <div className="flex items-center gap-3">
                    <TabsList aria-label="Channel source">
                        <TabsTrigger value="rtmp" className="gap-1.5"><Radio size={15} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />RTMP</TabsTrigger>
                        <TabsTrigger value="external" className="gap-1.5"><Globe size={15} className="text-amber-700 dark:text-amber-400" aria-hidden="true" />HLS</TabsTrigger>
                    </TabsList>
                    {!loading && !error && <span className="text-xs tabular-nums text-muted-foreground">{filteredChannels.length} channel{filteredChannels.length === 1 ? "" : "s"}</span>}
                    </div>
                    <div className="relative w-full sm:w-64">
                        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            type="search"
                            aria-label="Search channels"
                            placeholder="Search channels..."
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            className="h-9 pl-9 bg-secondary"
                        />
                    </div>
                </div>
                <TabsContent value={source}>
            {loading && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {[...Array(3)].map((_, i) => (
                        <div key={i} className="h-28 rounded-xl bg-secondary/50 animate-pulse" />
                    ))}
                </div>
            )}

            {!loading && error && (
                <div className="flex items-center gap-2 text-red-400 text-sm">
                    <AlertTriangle size={16} />
                    {error}
                </div>
            )}

            {!loading && !error && filteredChannels.length === 0 && (
                <div className="text-center py-16 text-muted-foreground">
                    <Tv2 size={40} className="mx-auto mb-3 opacity-30" />
                    <p className="font-medium">{searchTerm ? "No matching channels" : `No ${sourceLabel} channels found`}</p>
                    <p className="text-sm mt-1">
                        {searchTerm ? `No ${sourceLabel} channels match your search.` : "Create a Live TV channel to manage its EPG."}
                    </p>
                    {!searchTerm && <Link
                        href="/admin/content/live-tv/new"
                        className="inline-flex mt-4 items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
                    >
                        Add Live TV Channel
                    </Link>}
                </div>
            )}

            {!loading && !error && filteredChannels.length > 0 && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {filteredChannels.map((ch) => (
                            <Link
                                key={ch.id}
                                href={`/admin/content/epg/${ch.id}`}
                                className="group flex min-w-0 items-center gap-3 rounded-lg border border-border bg-card p-3.5 transition-colors hover:border-primary/40 hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary">
                                    <ChannelLogo channel={ch} />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="line-clamp-2 break-words text-sm font-semibold text-foreground transition-colors group-hover:text-primary">{ch.title}</p>
                                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                        <span className="font-medium">{ch.source === "external" ? "HLS" : ch.source.toUpperCase()}</span>
                                        <span aria-hidden="true">·</span>
                                        {ch.source === "external" ? (
                                            <>
                                                <span className="flex items-center gap-1.5"><span className={`h-1.5 w-1.5 rounded-full ${ch.epg_url ? "bg-emerald-500" : "bg-muted-foreground/50"}`} />{ch.epg_url ? "XMLTV Feed linked" : "No XMLTV Feed URL"}</span>
                                                <span aria-hidden="true">·</span>
                                                <span
                                                    className={`font-semibold ${!epgAvailabilityError && epgChannels?.includes(ch.id) ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground/60"}`}
                                                    title={epgAvailabilityError ? "EPG availability could not be checked" : !epgChannels ? "Checking EPG availability" : epgChannels.includes(ch.id) ? "EPG programmes available" : "No EPG programmes saved"}
                                                    aria-label={epgAvailabilityError ? "EPG availability unknown" : !epgChannels ? "Checking EPG availability" : epgChannels.includes(ch.id) ? "EPG available" : "EPG not available"}
                                                >EPG</span>
                                            </>
                                        ) : (
                                            <span className="flex items-center gap-1.5"><StatusDot status={ch.stream_status} />{ch.stream_status === "live" ? "Live" : ch.stream_status === "error" ? "Error" : "Idle"}</span>
                                        )}
                                    </div>
                                </div>
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-secondary/60 text-muted-foreground transition-colors group-hover:border-primary/30 group-hover:bg-primary/10 group-hover:text-primary">
                                    <ChevronRight size={16} aria-hidden="true" />
                                </div>
                            </Link>
                    ))}
                </div>
            )}
                </TabsContent>
            </Tabs>
        </div>
    );
}
