"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { Download, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { createLiveTvChannel, importEPGXMLTV, listCategories, listLiveTvChannels, type CategoryOut, type LiveTvChannelOut } from "@/lib/api";
import { prepareChannelImport, readChannelFile, type ChannelImportRow } from "./channel-import";

async function loadExistingChannels() {
    const channels: LiveTvChannelOut[] = [];
    for (let page = 1; ; page++) {
        const batch = await listLiveTvChannels({ page, page_size: 100 });
        channels.push(...batch);
        if (batch.length < 100) return channels;
    }
}

async function loadImportContext() {
    const categories: CategoryOut[] = [];
    for (let page = 1; ; page++) {
        const result = await listCategories({ page, page_size: 100, content_type: "livestream" });
        categories.push(...result.items);
        if (categories.length >= result.total || !result.items.length) break;
    }
    return { categories, channels: await loadExistingChannels() };
}

function errorMessage(error: unknown) {
    if (isAxiosError(error)) {
        const detail: unknown = error.response?.data?.detail;
        if (typeof detail === "string") return detail;
        if (Array.isArray(detail)) return detail.map((item) => item.msg ?? "Invalid channel data").join("; ");
    }
    return error instanceof Error ? error.message : "Import failed.";
}

function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([
        'FAST CHANNEL,HLS,EPG,Category / Tag,DESCRIPTION,LANGUAGE,RIGHTS,Graphics Kit\r\nExample TV,https://example.com/live/manifest.m3u8,,Travel,Example channel,EN,,\r\n',
    ], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "live-tv-channels-template.csv";
    link.click();
    URL.revokeObjectURL(url);
}

export function ImportChannelsDialog({ onImported }: { onImported: () => void }) {
    const [open, setOpen] = useState(false);
    const [rows, setRows] = useState<ChannelImportRow[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [reading, setReading] = useState(false);
    const [importing, setImporting] = useState(false);
    const [dragging, setDragging] = useState(false);
    const [fileName, setFileName] = useState<string | null>(null);
    const [active, setActive] = useState(false);
    const [progress, setProgress] = useState({ done: 0, total: 0 });
    const fileInputRef = useRef<HTMLInputElement>(null);
    const context = useQuery({ queryKey: ["live-tv-import-context"], queryFn: loadImportContext, enabled: open, staleTime: 0 });
    const busy = reading || importing;
    const ready = rows.filter((row) => !row.errors.length && row.status !== "imported");
    const imported = rows.filter((row) => row.status === "imported").length;
    const failed = rows.filter((row) => row.status === "failed").length;

    async function selectFile(file?: File) {
        if (busy || !context.data || context.isFetching || !file) return;
        setRows([]);
        setError(null);
        setFileName(null);
        setProgress({ done: 0, total: 0 });
        setReading(true);
        try {
            const prepared = prepareChannelImport(await readChannelFile(file), context.data.categories);
            setFileName(file.name);
            setRows(prepared.map((row) => ({
                ...row,
                errors: context.data.channels.some((channel) => channel.slug === row.payload.slug || channel.stream_url === row.payload.stream_url)
                    ? [...row.errors, "Channel already exists."] : row.errors,
            })));
        } catch (error) {
            setError(errorMessage(error));
        } finally {
            setReading(false);
        }
    }

    async function importChannels() {
        if (busy || !ready.length) return;
        setImporting(true);
        setError(null);
        setProgress({ done: 0, total: ready.length });
        let created = 0;
        try {
            const existing = await loadExistingChannels();
            for (const [position, row] of ready.entries()) {
                let result: Pick<ChannelImportRow, "status" | "message" | "warnings">;
                if (existing.some((channel) => channel.slug === row.payload.slug || channel.stream_url === row.payload.stream_url)) {
                    result = { status: "failed", message: "Channel already exists; not imported.", warnings: row.warnings };
                } else {
                    try {
                        const channel = await createLiveTvChannel({ ...row.payload, is_active: active });
                        existing.push(channel);
                        created++;
                        let warnings = row.warnings;
                        if (row.payload.epg_url) {
                            try {
                                const guide = await importEPGXMLTV(channel.id, row.payload.epg_url, true);
                                if (guide.imported === 0 || guide.skipped > 0 || guide.errors.length > 0) {
                                    warnings = [...warnings, `Channel created; EPG import completed with ${guide.imported} programs, ${guide.skipped} skipped.`];
                                }
                            } catch (error) {
                                warnings = [...warnings, `Channel created, but EPG import failed: ${errorMessage(error)}`];
                            }
                        }
                        result = { status: "imported", message: undefined, warnings };
                    } catch (error) {
                        result = { status: "failed", message: errorMessage(error), warnings: row.warnings };
                    }
                }
                setRows((current) => current.map((item) => item.row === row.row ? { ...item, ...result } : item));
                setProgress({ done: position + 1, total: ready.length });
            }
        } catch (error) {
            setError(errorMessage(error));
        } finally {
            setImporting(false);
            if (created) onImported();
        }
    }

    return (
        <Dialog open={open} onOpenChange={(value) => {
            if (busy) return;
            setOpen(value);
            if (value) {
                setRows([]);
                setError(null);
                setFileName(null);
                setDragging(false);
                setActive(false);
                setProgress({ done: 0, total: 0 });
            }
        }}>
            <DialogTrigger asChild>
                <Button variant="outline"><Upload className="mr-2 h-4 w-4" />Import Channels (M3U8 / HLS)</Button>
            </DialogTrigger>
            <DialogContent className="flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl flex-col overflow-y-auto rounded-lg" onInteractOutside={(event) => { if (busy) event.preventDefault(); }} onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}>
                <DialogHeader>
                    <DialogTitle>Import TV Channels</DialogTitle>
                    <DialogDescription>External Live Feed (M3U8 / HLS)</DialogDescription>
                </DialogHeader>
                <div className="flex justify-end">
                    <Button type="button" variant="outline" onClick={downloadTemplate}><Download className="mr-2 h-4 w-4" />Template</Button>
                </div>
                <div
                    className={`flex min-h-48 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-6 text-center transition-colors ${dragging ? "border-primary bg-primary/5" : "border-border bg-card/30"}`}
                    onDragOver={(event) => {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = busy || !context.data || context.isFetching ? "none" : "copy";
                        if (!busy && context.data && !context.isFetching) setDragging(true);
                    }}
                    onDragLeave={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
                    }}
                    onDrop={(event) => {
                        event.preventDefault();
                        setDragging(false);
                        void selectFile(event.dataTransfer.files[0]);
                    }}
                >
                    <Upload size={30} className="text-muted-foreground/60" aria-hidden="true" />
                    <div className="space-y-1">
                        <p className="max-w-full break-all text-sm font-semibold text-foreground">{fileName || "Drag & drop your file here"}</p>
                        <p className="text-xs text-muted-foreground">CSV or Excel (.xls, .xlsx), max 10 MB</p>
                    </div>
                    <Input ref={fileInputRef} id="channel-import-file" type="file" accept=".csv,.xls,.xlsx" className="hidden" disabled={busy || !context.data || context.isFetching} onChange={(event) => {
                        void selectFile(event.target.files?.[0]);
                        event.target.value = "";
                    }} />
                    <Button type="button" disabled={busy || !context.data || context.isFetching} onClick={() => fileInputRef.current?.click()}><Upload className="mr-2 h-4 w-4" />Browse Files</Button>
                </div>
                {(context.isFetching || reading) && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{reading ? "Reading file..." : "Loading existing channels and categories..."}</p>}
                {context.isError && <div role="alert" className="text-sm text-destructive">{errorMessage(context.error)} <Button variant="outline" size="sm" onClick={() => void context.refetch()}>Retry</Button></div>}
                {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
                {rows.length > 0 && <>
                    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                        <p role="status">{rows.length} rows / {ready.length} eligible / {imported} imported / {rows.filter((row) => row.errors.length).length} invalid / {failed} failed</p>
                        <div className="flex items-center gap-2"><Switch id="activate-imported-channels" checked={active} onCheckedChange={setActive} disabled={busy || imported > 0} /><Label htmlFor="activate-imported-channels">Activate imported channels</Label></div>
                    </div>
                    <div className="max-h-80 shrink-0 overflow-auto rounded-md border border-border">
                        <table className="w-full min-w-[600px] text-left text-sm">
                            <thead className="sticky top-0 bg-secondary"><tr><th className="p-3">Row</th><th className="p-3">Channel</th><th className="p-3">Language</th><th className="p-3">Status</th></tr></thead>
                            <tbody>{rows.map((row) => <tr key={row.row} className="border-t border-border align-top">
                                <td className="p-3">{row.row}</td>
                                <td className="max-w-64 break-words p-3"><p className="font-medium">{row.payload.title || "(Missing name)"}</p><p title={row.payload.stream_url ?? undefined} className="mt-1 line-clamp-2 break-all text-xs text-muted-foreground">{row.payload.stream_url}</p></td>
                                <td className="max-w-32 break-words p-3">{row.payload.language?.join(", ") || "-"}</td>
                                <td className="max-w-80 break-words p-3"><p className={row.errors.length || row.status === "failed" ? "text-destructive" : ""}>{row.errors.length ? "Invalid" : row.status === "imported" ? "Imported" : row.status === "failed" ? "Failed" : "Ready"}</p>
                                    {[...row.errors, ...(row.message ? [row.message] : [])].map((message, index) => <p key={`error-${index}`} className="mt-1 text-xs text-destructive">{message}</p>)}
                                    {row.warnings.map((message, index) => <p key={`warning-${index}`} className="mt-1 text-xs text-muted-foreground">{message}</p>)}
                                </td>
                            </tr>)}</tbody>
                        </table>
                    </div>
                </>}
                {progress.total > 0 && <div aria-live="polite" className="space-y-1 text-sm"><p>{importing ? "Importing" : "Processed"} {progress.done} / {progress.total}</p><progress className="h-2 w-full accent-primary" value={progress.done} max={progress.total} /></div>}
                <DialogFooter className="gap-2">
                    <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Close</Button>
                    <Button disabled={busy || !ready.length} onClick={() => void importChannels()}>{importing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}{failed ? "Retry" : "Import"} {ready.length} Channels</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}