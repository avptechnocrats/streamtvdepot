"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Plus, Search, Tv2, AlertTriangle, CheckCircle2, Radio, Globe } from "lucide-react";
import { listLiveTvChannels, deleteLiveTvChannel, type LiveTvChannelOut } from "@/lib/api";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LiveTvCard } from "./_components/LiveTvCard";
import { ImportChannelsDialog } from "./_components/ImportChannelsDialog";

export default function LiveTvPage() {
    const [channels, setChannels] = useState<LiveTvChannelOut[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [source, setSource] = useState("rtmp");
    const requestRef = useRef(0);
    const [confirmDelete, setConfirmDelete] = useState<LiveTvChannelOut | null>(null);
    const [toastMsg, setToastMsg] = useState<{ text: string; ok: boolean } | null>(null);

    function toast(text: string, ok = true) {
        setToastMsg({ text, ok });
        setTimeout(() => setToastMsg(null), 3000);
    }

    const fetchChannels = useCallback(async () => {
        const requestId = ++requestRef.current;
        setLoading(true);
        setError(null);
        try {
            const results: LiveTvChannelOut[] = [];
            for (let page = 1; ; page++) {
                const batch = await listLiveTvChannels({ search: search || undefined, page, page_size: 100 });
                if (requestId !== requestRef.current) return;
                results.push(...batch);
                if (batch.length < 100) break;
            }
            setChannels(results);
        } catch (err: unknown) {
            if (requestId === requestRef.current) setError(err instanceof Error ? err.message : "Failed to load channels");
        } finally {
            if (requestId === requestRef.current) setLoading(false);
        }
    }, [search]);

    useEffect(() => {
        fetchChannels();
    }, [fetchChannels]);

    useEffect(() => {
        if (new URLSearchParams(window.location.search).get("tab") === "external") {
            setSource("external");
        }
    }, []);

    const handleDeleteConfirm = async () => {
        if (!confirmDelete) return;
        try {
            await deleteLiveTvChannel(confirmDelete.id);
            setChannels((prev) => prev.filter((c) => c.id !== confirmDelete.id));
            toast(`"${confirmDelete.title}" deleted`);
        } catch {
            toast("Failed to delete channel", false);
        } finally {
            setConfirmDelete(null);
        }
    };

    const filteredChannels = channels.filter((channel) => channel.source === source);

    return (
        <div className="p-6 space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                    <h1 className="text-xl font-bold text-foreground">Live TV</h1>
                    <p className="text-sm text-muted-foreground mt-0.5">Manage your live TV channels</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <ImportChannelsDialog onImported={() => { setSource("external"); void fetchChannels(); }} />
                    <Link
                        href="/admin/content/live-tv/new"
                        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:brightness-110 transition-all"
                    >
                        <Plus size={16} /> Add Channel
                    </Link>
                </div>
            </div>

            <Tabs value={source} onValueChange={setSource} className="space-y-4">
            {/* Search */}
            <div className="flex items-center gap-4 flex-wrap border-b border-border pb-4">
                <TabsList aria-label="Channel source">
                    <TabsTrigger value="rtmp" className="gap-1.5"><Radio size={15} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />RTMP</TabsTrigger>
                    <TabsTrigger value="external" className="gap-1.5"><Globe size={15} className="text-amber-700 dark:text-amber-400" aria-hidden="true" />HLS</TabsTrigger>
                </TabsList>
                <div className="relative ml-auto">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <input
                        type="search"
                        aria-label="Search channels"
                        placeholder="Search channels…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="h-8 w-64 pl-8 pr-3 rounded-md bg-secondary border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary transition-colors"
                    />
                </div>
            </div>

            <TabsContent value={source}>
            {/* Error */}
            {error && (
                <div className="flex items-center gap-2 rounded-lg px-4 py-3 text-sm text-red-300 border border-red-500/20 bg-red-500/8">
                    <AlertTriangle size={14} /> {error}
                </div>
            )}

            {/* Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {loading
                    ? Array.from({ length: 8 }).map((_, i) => (
                        <div key={i} className="rounded-2xl border border-border bg-card overflow-hidden animate-pulse">
                            <div className="h-36 bg-muted" />
                            <div className="p-4 space-y-3">
                                <div className="h-4 bg-muted rounded w-3/4" />
                                <div className="h-3 bg-muted rounded w-1/2" />
                                <div className="h-3 bg-muted rounded w-full" />
                            </div>
                        </div>
                    ))
                    : filteredChannels.length === 0
                        ? (
                            <div className="col-span-full py-16 flex flex-col border border-border rounded-xl bg-card items-center gap-3 text-muted-foreground">
                                <div className="rounded-xl bg-secondary p-4">
                                    <Tv2 size={40} className="opacity-20" />
                                </div>
                                <p className="text-sm">No {source === "rtmp" ? "RTMP" : "HLS"} channels found</p>
                            </div>
                        )
                        : filteredChannels.map((channel) => (
                            <LiveTvCard
                                key={channel.id}
                                channel={channel}
                                onDelete={() => setConfirmDelete(channel)}
                                onUpdate={(updated) =>
                                    setChannels((prev) =>
                                        prev.map((c) => (c.id === updated.id ? updated : c))
                                    )
                                }
                            />
                        ))}
            </div>
            </TabsContent>
            </Tabs>

            {/* Delete confirm dialog */}
            {confirmDelete && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
                    <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 space-y-4 shadow-2xl">
                        <h2 className="text-base font-semibold text-foreground">Delete Channel</h2>
                        <p className="text-sm text-muted-foreground">
                            Are you sure you want to delete{" "}
                            <span className="font-medium text-foreground">&ldquo;{confirmDelete.title}&rdquo;</span>?
                            This action cannot be undone.
                        </p>
                        <div className="flex gap-3 justify-end pt-2">
                            <button
                                type="button"
                                onClick={() => setConfirmDelete(null)}
                                className="px-4 py-2 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleDeleteConfirm}
                                className="px-4 py-2 rounded-lg bg-red-500 text-white text-sm font-semibold hover:bg-red-600 transition-colors"
                            >
                                Delete
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Toast */}
            {toastMsg && (
                <div className={`fixed bottom-6 right-6 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium transition-all ${toastMsg.ok ? "bg-card border-border text-foreground" : "bg-red-500/10 border-red-500/20 text-red-300"}`}>
                    {toastMsg.ok
                        ? <CheckCircle2 size={15} className="text-primary" />
                        : <AlertTriangle size={15} />}
                    {toastMsg.text}
                </div>
            )}
        </div>
    );
}
