"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { CalendarDays, Tv2, AlertTriangle, Search } from "lucide-react";
import { listEPGChannels, type EPGChannelSummary } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const SOURCE_BADGE: Record<string, string> = {
    rtmp: "bg-blue-500/10 text-blue-400 border border-blue-500/20",
    srt: "bg-purple-500/10 text-purple-400 border border-purple-500/20",
    external: "bg-amber-500/10 text-amber-400 border border-amber-500/20",
};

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
    const loading = isPending || searchTerm !== debouncedSearch;
    const error = queryError ? queryError.message || "Failed to load channels" : null;
    const filteredChannels = channels.filter((channel) => channel.source === source);
    const sourceLabel = source === "rtmp" ? "RTMP" : "HLS";

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(searchTerm), 300);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    return (
        <div className="p-6 space-y-6">
            {/* Header */}
            <div>
                <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
                    <CalendarDays size={20} className="text-primary" />
                    EPG — Electronic Program Guide
                </h1>
                <p className="text-sm text-muted-foreground mt-1">
                    Manage program schedules for your internal RTMP live TV channels.
                </p>
            </div>

            {/* Info banner */}
            <div className="rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-muted-foreground">
                Only internal RTMP channels or external HLS (having XMLTV data) appear here. To add an internal channel, go to{" "}
                <Link href="/admin/content/live-tv" className="text-primary underline underline-offset-2">
                    Live TV
                </Link>{" "}
                and create it with an RTMP source.
            </div>

            <Tabs value={source} onValueChange={setSource} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                    <TabsList aria-label="Channel source">
                        <TabsTrigger value="rtmp">RTMP</TabsTrigger>
                        <TabsTrigger value="external">HLS</TabsTrigger>
                    </TabsList>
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
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filteredChannels.map((ch) => (
                            <Link
                                key={ch.id}
                                href={`/admin/content/epg/${ch.id}`}
                                className="group relative flex flex-col gap-3 rounded-xl border border-border bg-card p-4 hover:border-primary/40 hover:bg-accent/30 transition-all"
                            >
                                {/* Thumbnail */}
                                <div className="flex items-center gap-3">
                                    <div className="w-14 h-14 rounded-lg bg-secondary flex items-center justify-center shrink-0 overflow-hidden">
                                        <ChannelLogo channel={ch} />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <p className="font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                                            {ch.title}
                                        </p>
                                        <div className="flex items-center gap-2 mt-1">
                                            <span className={`text-xs px-1.5 py-0.5 rounded font-medium uppercase tracking-wide ${SOURCE_BADGE[ch.source] ?? ""}`}>
                                                {ch.source === "external" ? "HLS" : ch.source}
                                            </span>
                                            {ch.source !== "external" && <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                                <StatusDot status={ch.stream_status} />
                                                {ch.stream_status === "live" ? "Live" : ch.stream_status === "error" ? "Error" : "Idle"}
                                            </span>}
                                        </div>
                                    </div>
                                </div>

                                {/* Manage EPG button hint */}
                                <div className="flex items-center justify-between text-xs text-muted-foreground border-t border-border/60 pt-2">
                                    <span>Click to manage schedule</span>
                                    <CalendarDays size={14} className="text-primary opacity-70 group-hover:opacity-100 transition-opacity" />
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
