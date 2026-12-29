"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { lookupDeletedAccount, type DisputeLookup, type DisputeResult } from "@/lib/api";

const schema = z.object({
    ticket: z.string().trim().regex(/^[A-Za-z0-9_-]{3,64}$/),
    reason: z.string().min(1), kind: z.string().min(1), reference: z.string().trim().min(1).max(255),
});
const selectClass = "mt-1 h-10 w-full rounded-md border border-input bg-background px-3";
const date = (value: string | null) => value ? new Date(value).toLocaleString() : "-";

function Ledger({ title, headings, rows }: { title: string; headings: string[]; rows: (string | null)[][] }) {
    if (!rows.length) return null;
    return <section className="space-y-2">
        <h2 className="font-semibold">{title}</h2>
        <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
                <thead className="bg-muted text-muted-foreground"><tr>{headings.map(label => <th key={label} className="whitespace-nowrap p-3 font-medium">{label}</th>)}</tr></thead>
                <tbody className="divide-y divide-border">{rows.map((row, index) => <tr key={index}>{row.map((cell, column) =>
                    <td className="min-w-28 max-w-60 break-words p-3 align-top" key={column}>{cell || "-"}</td>)}</tr>)}</tbody>
            </table>
        </div>
    </section>;
}

export function DeletedAccountLookup({ onClose }: { onClose: () => void }) {
    const { register, handleSubmit, reset, formState: { isSubmitting } } = useForm<DisputeLookup>({ resolver: zodResolver(schema) });
    const [result, setResult] = useState<DisputeResult>();
    const [page, setPage] = useState(1);
    const [error, setError] = useState("");
    function clear() {
        setError("");
        setResult(undefined);
        setPage(1);
    }
    useEffect(() => {
        const hide = () => { if (document.hidden) clear(); };
        document.addEventListener("visibilitychange", hide);
        return () => document.removeEventListener("visibilitychange", hide);
    }, []);
    const search = (target: number) => handleSubmit(async values => {
        clear();
        try {
            const data = await lookupDeletedAccount(values, target);
            if (!document.hidden) {
                setResult(data);
                setPage(target);
            }
        } catch (failure) {
            const status = (failure as { response?: { status?: number } }).response?.status;
            setError(status === 404 ? "No unique retained account found. Check the reference or use a payment ID."
                : status === 403 ? "You do not have access to deleted accounts."
                : status === 422 ? "Check the reference format. Payment, rental and subscription IDs must be UUIDs."
                : "Lookup unavailable. Try again or contact SuperAdmin.");
        }
    }, () => setError("Complete all fields. Ticket IDs must contain 3 to 64 letters, numbers, hyphens or underscores."));

    return <div className="min-w-0 space-y-6 p-4 text-sm sm:p-6">
        <div className="flex items-center gap-3">
            <Button variant="outline" size="icon" aria-label="Back to users" title="Back to users" onClick={onClose}><ArrowLeft /></Button>
            <h1 className="text-xl font-bold">Deleted Accounts</h1>
        </div>
        <form autoComplete="off" onChange={clear} onSubmit={search(1)}>
            <fieldset disabled={isSubmitting} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <label>Support ticket ID<Input {...register("ticket")} className="mt-1" required placeholder="CASE-123" maxLength={64} /></label>
                <label>Reason<select {...register("reason")} className={selectClass} required>
                    <option value="">Select reason</option>
                    {["Payment dispute", "Subscription dispute", "Refund request", "Rental or PPV dispute"].map(reason => <option key={reason}>{reason}</option>)}
                </select></label>
                <label>Reference type<select {...register("kind")} className={selectClass}>
                    <option value="invoice">Invoice number</option><option value="transaction">Gateway transaction</option>
                    <option value="payment">Payment ID</option><option value="subscription">Subscription ID</option><option value="rental">Rental ID</option>
                </select></label>
                <label>Exact reference<Input {...register("reference")} className="mt-1" required maxLength={255} /></label>
                <div className="col-span-full flex flex-wrap gap-2">
                    <Button type="submit"><Search className="mr-2 size-4" />{isSubmitting ? "Searching..." : "Search"}</Button>
                    <Button variant="outline" type="button" onClick={() => { reset(); clear(); }}><X className="mr-2 size-4" />Clear</Button>
                </div>
            </fieldset>
        </form>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {result && <>
            <dl className="grid gap-4 border-y py-4 sm:grid-cols-2 lg:grid-cols-4">
                <div><dt className="text-muted-foreground">Deleted</dt><dd>{date(result.deleted_at)}</dd></div>
                {Object.entries(result.contact).map(([field, value]) => <div key={field}><dt className="capitalize text-muted-foreground">{field}</dt><dd>{value ?? "Not retained"}</dd></div>)}
            </dl>
            <Ledger title="Payments and PPV" headings={["Payment ID", "Transaction", "Type", "Reference", "Amount", "Status", "Paid / created", "Refunded"]}
                rows={result.payments.map(item => [item.id, item.gateway_transaction_id, item.reference_type, item.reference_id, `${item.currency} ${item.amount}`, item.status, date(item.paid_at || item.created_at), date(item.refunded_at)])} />
            <Ledger title="Invoices" headings={["Invoice", "Payment ID", "Issued", "Amount"]}
                rows={result.invoices.map(item => [item.invoice_number, item.payment_id, date(item.issued_at), `${item.currency} ${item.amount}`])} />
            <Ledger title="Subscriptions and access" headings={["Subscription ID", "Plan ID", "Status", "Started", "Expires", "Cancelled", "Content ID", "Payment ID"]}
                rows={result.subscriptions.map(item => [item.id, item.plan_id, item.status, date(item.started_at), date(item.expires_at), date(item.cancelled_at), item.content_id, item.payment_id])} />
            <Ledger title="Rentals" headings={["Purchase ID", "Rental ID", "Amount paid", "Rented", "Expires"]}
                rows={result.rentals.map(item => [item.id, item.rental_id, String(item.amount_paid), date(item.rented_at), date(item.expires_at)])} />
            {(page > 1 || result.more) && <div className="flex items-center justify-end gap-3">
                <Button variant="outline" size="icon" title="Previous page" aria-label="Previous page" disabled={page === 1} onClick={search(page - 1)}><ChevronLeft /></Button>
                Page {page}
                <Button variant="outline" size="icon" title="Next page" aria-label="Next page" disabled={!result.more} onClick={search(page + 1)}><ChevronRight /></Button>
            </div>}
        </>}
    </div>;
}