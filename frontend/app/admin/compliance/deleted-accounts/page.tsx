"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Download, Eye, EyeOff, History, Lock, Search, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { archiveAction, complianceTenants, searchArchive, type ArchiveCommand, type ArchiveLookup, type ArchiveResponse, type ArchiveSummary } from "@/lib/api";

const schema = z.object({
    client_id: z.string().uuid(), kind: z.string().min(1), reference: z.string().trim().min(1).max(255),
    purpose: z.string().min(1), case_number: z.string().trim().regex(/^[A-Za-z0-9_-]{3,64}$/),
});
const selectStyle = "mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const purposes = ["Payment dispute", "Subscription dispute", "Tax review", "Legal request", "Compliance review"];
const kinds = { transaction: "Gateway transaction", invoice: "Invoice number", payment: "Payment ID", subscription: "Subscription ID", rental: "Rental ID", archive: "Archive ID" };

export default function DeletedAccounts() {
    const tenants = useQuery(complianceTenants);
    const { register, handleSubmit, formState: { isSubmitting } } = useForm<ArchiveLookup>({ resolver: zodResolver(schema) });
    const [match, setMatch] = useState<{ lookup: ArchiveLookup; record: ArchiveSummary }>();
    const [identity, setIdentity] = useState<ArchiveResponse["identity"]>();
    const [history, setHistory] = useState<ArchiveResponse["history"]>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!identity) return;
        const hide = () => setIdentity(undefined);
        const timeout = window.setTimeout(hide, 60_000);
        document.addEventListener("visibilitychange", hide);
        return () => {
            clearTimeout(timeout);
            document.removeEventListener("visibilitychange", hide);
        };
    }, [identity]);

    function resetResult() {
        setIdentity(undefined);
        setHistory(undefined);
        setMatch(undefined);
        setError("");
    }

    async function search(lookup: ArchiveLookup) {
        resetResult();
        try {
            setMatch({ lookup, record: await searchArchive(lookup) });
        } catch (failure) {
            const status = (failure as { response?: { status?: number } }).response?.status;
            setError(status === 404 ? "No matching archive." : status === 409 ? "Multiple matches. Use a unique payment ID." : "Search failed. Check the reference and access permissions.");
        }
    }

    async function perform(action: ArchiveCommand) {
        if (!match || busy) return;
        if (action === "release" && !window.confirm("Release this legal hold? Expired identity data will be permanently erased immediately.")) return;
        if (action === "hold" && !window.confirm("Suspend automatic erasure for this case until the legal hold is released?")) return;
        if (action === "export" && !window.confirm("Download personal data for this case to an approved secure location?")) return;
        setBusy(true);
        setIdentity(undefined);
        setHistory(undefined);
        setError("");
        try {
            const { identity: details, history: events, ...record } = await archiveAction(match.lookup, match.record.archive_id, action);
            setMatch({ lookup: match.lookup, record });
            if (action === "history") setHistory(events);
            if (action === "reveal" && !document.hidden) setIdentity(details);
            if (action === "export" && details) {
                const data = { ...record, client_id: match.lookup.client_id, case_number: match.lookup.case_number, identity: details };
                const link = document.createElement("a");
                link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
                link.download = `archive-${record.archive_id}.json`;
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            }
        } catch {
            resetResult();
            setError("Action failed. Check your access and search again.");
        } finally {
            setBusy(false);
        }
    }

    if (tenants.isPending) return <p role="status">Checking compliance access...</p>;
    if (tenants.isError) return <Button onClick={() => tenants.refetch()}>Retry access check</Button>;
    if (!tenants.data.length) return <p>Compliance access required.</p>;
    const record = match?.record;
    return <main className="mx-auto max-w-5xl space-y-6 text-sm">
        <h1 className="text-2xl font-semibold">Deleted Accounts</h1>
        <form autoComplete="off" onChange={resetResult} onSubmit={handleSubmit(search, () => setError("Complete all fields. Case IDs must be 3 to 64 letters, digits, underscores or hyphens."))}>
            <fieldset disabled={busy || isSubmitting} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label>Tenant<select {...register("client_id")} className={selectStyle} required>
                    <option value="">Select tenant</option>{tenants.data.map(tenant => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
                </select></label>
                <label>Purpose<select {...register("purpose")} className={selectStyle} required>
                    <option value="">Select purpose</option>{purposes.map(purpose => <option key={purpose}>{purpose}</option>)}
                </select></label>
                <label>Case ID<Input className="mt-1" {...register("case_number")} required placeholder="CASE-1024" /></label>
                <label>Reference type<select {...register("kind")} className={selectStyle}>
                    {Object.entries(kinds).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                </select></label>
                <label>Exact reference<Input className="mt-1" {...register("reference")} required maxLength={255} /></label>
                <Button className="self-end" type="submit"><Search className="mr-2 size-4" />{isSubmitting ? "Searching..." : "Search"}</Button>
            </fieldset>
        </form>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {record && <section className="space-y-4 border-t pt-5">
            <h2 className="text-lg font-semibold">{record.legal_hold ? "On legal hold" : record.available ? "Retained" : "Identity unavailable"}</h2>
            <p className="break-all">Archive ID: {record.archive_id}</p>
            {record.deleted_at && <p>Deleted: {new Date(record.deleted_at).toLocaleString()}</p>}
            {record.expires_at && <p>Retention deadline: {new Date(record.expires_at).toLocaleString()}</p>}
            <fieldset disabled={busy} className="flex flex-wrap gap-2">
                {record.available && <>
                    <Button onClick={() => identity ? setIdentity(undefined) : perform("reveal")}>{identity ? <EyeOff /> : <Eye />}{identity ? "Hide" : "Reveal identity"}</Button>
                    <Button variant="outline" onClick={() => perform("export")}><Download />Export JSON</Button>
                    <Button variant="outline" onClick={() => perform(record.legal_hold ? "release" : "hold")}>{record.legal_hold ? <Unlock /> : <Lock />}{record.legal_hold ? "Release hold" : "Place hold"}</Button>
                </>}
                <Button variant="outline" onClick={() => perform("history")}><History />Access history</Button>
            </fieldset>
            {busy && <p role="status">Processing...</p>}
            {identity && <dl className="divide-y">{Object.entries(identity).map(([key, value]) => <div key={key} className="grid gap-1 py-2 sm:grid-cols-3">
                <dt className="capitalize text-muted-foreground">{key.replaceAll("_", " ")}</dt><dd className="break-all sm:col-span-2">{value}</dd>
            </div>)}</dl>}
            {history && <div><h3 className="font-semibold">Latest 100 events</h3><ol className="divide-y">{history.map((entry, index) => <li key={index} className="space-y-1 py-3">
                <strong className="capitalize">{entry.action}</strong> · {new Date(entry.created_at).toLocaleString()}
                <p className="break-words">{entry.reason}</p><p className="break-all text-muted-foreground">Actor: {entry.actor_id ?? "System"}</p>
            </li>)}</ol></div>}
        </section>}
    </main>;
}