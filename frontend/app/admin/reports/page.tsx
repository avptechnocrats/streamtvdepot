"use client";

import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, XAxis, YAxis } from "recharts";
import { AlertTriangle, BadgeDollarSign, Clapperboard, Headphones, MessageSquare, Radio, RefreshCw, Tv, Users } from "lucide-react";
import { fetchAdminReports } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const metricStyles = {
    emerald: { card: "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30", icon: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300" },
    sky: { card: "border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30", icon: "bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-300" },
    violet: { card: "border-violet-200 bg-violet-50/60 dark:border-violet-900 dark:bg-violet-950/30", icon: "bg-violet-100 text-violet-700 dark:bg-violet-900/60 dark:text-violet-300" },
    amber: { card: "border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/30", icon: "bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300" },
    rose: { card: "border-rose-200 bg-rose-50/60 dark:border-rose-900 dark:bg-rose-950/30", icon: "bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300" },
};

function Metric({ label, value, note, icon: Icon, tone }: { label: string; value: number; note: string; icon: React.ElementType; tone: keyof typeof metricStyles }) {
    return (
        <div className={`rounded-lg border p-4 ${metricStyles[tone].card}`}>
            <div className="flex items-start justify-between gap-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p>
                <span className={`shrink-0 rounded-md p-2 ${metricStyles[tone].icon}`}><Icon size={18} /></span>
            </div>
            <p className="mt-3 text-2xl font-display font-700 text-foreground">{value.toLocaleString()}</p>
            <p className="mt-1 text-xs text-muted-foreground">{note}</p>
        </div>
    );
}

function StatusList({ items, emptyText }: { items: Record<string, number>; emptyText: string }) {
    const entries = Object.entries(items);
    if (!entries.length) return <p className="text-sm text-muted-foreground py-5">{emptyText}</p>;

    return (
        <div className="divide-y divide-border">
            {entries.map(([label, count], index) => (
                <div key={label} className="flex items-center justify-between gap-4 py-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2 capitalize text-muted-foreground"><span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLORS[index % STATUS_COLORS.length] }} />{label.replaceAll("_", " ")}</span>
                    <span className="font-semibold tabular-nums text-foreground">{count.toLocaleString()}</span>
                </div>
            ))}
        </div>
    );
}

const STATUS_COLORS = ["hsl(var(--primary))", "hsl(188 82% 60%)", "hsl(42 92% 58%)", "hsl(0 72% 56%)", "hsl(215 18% 58%)"];

function StatusDonut({ items, emptyText }: { items: Record<string, number>; emptyText: string }) {
    const entries = Object.entries(items).map(([name, value]) => ({ name: name.replaceAll("_", " "), value }));
    if (!entries.length) return <p className="py-16 text-center text-sm text-muted-foreground">{emptyText}</p>;

    return (
        <div className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <ChartContainer className="h-[220px] w-full" config={{ value: { label: "Payments", color: "hsl(var(--primary))" } } satisfies ChartConfig}>
                <PieChart>
                    <ChartTooltip content={<ChartTooltipContent nameKey="name" />} />
                    <Pie data={entries} dataKey="value" nameKey="name" innerRadius={52} outerRadius={82} paddingAngle={3} strokeWidth={0}>
                        {entries.map((entry, index) => <Cell key={entry.name} fill={STATUS_COLORS[index % STATUS_COLORS.length]} />)}
                    </Pie>
                </PieChart>
            </ChartContainer>
            <div className="space-y-2">
                {entries.map((entry, index) => (
                    <div key={entry.name} className="flex items-center justify-between gap-3 text-xs">
                        <span className="flex min-w-0 items-center gap-2 capitalize text-muted-foreground"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: STATUS_COLORS[index % STATUS_COLORS.length] }} />{entry.name}</span>
                        <span className="font-semibold text-foreground">{entry.value.toLocaleString()}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

export default function ReportsPage() {
    const { data, isLoading, isFetching, refetch } = useQuery({
        queryKey: ["client-admin-reports", 6],
        queryFn: () => fetchAdminReports(6),
    });
    const summary = data?.summary;
    const revenueConfig = { value: { label: "Revenue", color: "#059669" } } satisfies ChartConfig;
    const audienceConfig = { value: { label: "New users", color: "#0284c7" } } satisfies ChartConfig;
    const subscriptionsConfig = { value: { label: "Subscriptions", color: "#d97706" } } satisfies ChartConfig;

    return (
        <div className="p-5 sm:p-8 space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                    <h1 className="text-2xl font-display font-700 text-foreground">Reports</h1>
                    <p className="mt-1 text-sm text-muted-foreground">Business performance for the last six months.</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching} className="self-start">
                    <RefreshCw size={15} className={isFetching ? "animate-spin" : ""} /> Refresh
                </Button>
            </div>

            {isLoading ? (
                <div role="status" aria-label="Loading reports" className="space-y-5 motion-reduce:[&_.animate-pulse]:animate-none">
                    <Skeleton className="h-10 w-full max-w-md" />
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        {Array.from({ length: 4 }, (_, index) => <div key={index} className="rounded-lg border border-border bg-card p-4"><div className="flex justify-between gap-3"><Skeleton className="h-3 w-28" /><Skeleton className="h-9 w-9" /></div><Skeleton className="mt-3 h-7 w-20" /><Skeleton className="mt-2 h-3 w-36 max-w-full" /></div>)}
                    </div>
                    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(19rem,0.65fr)]">
                        {[0, 1].map((index) => <div key={index} className="rounded-lg border border-border bg-card p-4"><Skeleton className="h-4 w-36" /><Skeleton className="mt-2 h-3 w-48 max-w-full" /><div className="mt-6 flex h-[260px] flex-col justify-between py-2" aria-hidden="true">{Array.from({ length: 5 }, (_, line) => <div key={line} className="border-t border-border/70" />)}</div></div>)}
                    </div>
                </div>
            ) : !data || !summary ? (
                <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">Reports are temporarily unavailable. Refresh to try again.</div>
            ) : (
                <Tabs defaultValue="revenue" className="space-y-5">
                    <div className="overflow-x-auto border-b border-border pb-3">
                    <TabsList aria-label="Report category" className="h-auto w-max justify-start bg-muted/50 p-1">
                        <TabsTrigger value="revenue" className="gap-1.5"><BadgeDollarSign size={14} className="text-emerald-500" />Revenue</TabsTrigger>
                        <TabsTrigger value="audience" className="gap-1.5"><Users size={14} className="text-cyan-500" />Audience</TabsTrigger>
                        <TabsTrigger value="content" className="gap-1.5"><Tv size={14} className="text-amber-500" />Content</TabsTrigger>
                        <TabsTrigger value="support" className="gap-1.5"><MessageSquare size={14} className="text-rose-500" />Support</TabsTrigger>
                    </TabsList>
                    </div>

                    <TabsContent value="revenue" className="space-y-4 m-0">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                            {data.revenue_by_currency.map(({ currency, amount }) => <Metric key={currency} label={`${currency} revenue`} value={amount} note="Successful payments, all time" icon={BadgeDollarSign} tone="emerald" />)}
                            {!data.revenue_by_currency.length && <Metric label="Revenue" value={0} note="No successful payments yet" icon={BadgeDollarSign} tone="emerald" />}
                            <Metric label="Successful payments" value={data.payment_statuses.SUCCESS ?? 0} note="Completed transactions" icon={BadgeDollarSign} tone="sky" />
                            <Metric label="Failed payments" value={data.payment_statuses.FAILED ?? 0} note="Review payment recovery" icon={AlertTriangle} tone="rose" />
                        </div>
                        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(19rem,0.65fr)]">
                            <div className="rounded-lg border border-border bg-card p-4">
                                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><span className="h-2 w-2 rounded-full bg-emerald-500" />Monthly revenue</h2>
                                <p className="mt-1 text-xs text-muted-foreground">Values are shown in the tenant's payment currency mix.</p>
                                <ChartContainer className="mt-4 h-[280px] w-full" config={revenueConfig}>
                                    <LineChart data={data.charts.revenue} margin={{ left: 8, right: 8, top: 8 }}><CartesianGrid vertical={false} /><XAxis dataKey="month" tickLine={false} axisLine={false} /><YAxis tickLine={false} axisLine={false} width={42} /><ChartTooltip content={<ChartTooltipContent />} /><Line type="monotone" dataKey="value" stroke="var(--color-value)" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} /></LineChart>
                                </ChartContainer>
                            </div>
                            <div className="rounded-lg border border-border bg-card p-4">
                                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><span className="h-2 w-2 rounded-full bg-sky-500" />Payment status</h2>
                                <p className="mt-1 text-xs text-muted-foreground">Transaction outcome distribution.</p>
                                <StatusDonut items={data.payment_statuses} emptyText="No payment activity yet." />
                            </div>
                        </div>
                    </TabsContent>

                    <TabsContent value="audience" className="space-y-4 m-0">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                            <Metric label="Registered users" value={summary.total_users} note="All audience accounts" icon={Users} tone="sky" />
                            <Metric label="Active subscriptions" value={summary.active_subscriptions} note="Currently entitled viewers" icon={BadgeDollarSign} tone="emerald" />
                            <Metric label="Auto-renew on" value={summary.auto_renewing_subscriptions} note="Active subscriptions renewing automatically" icon={RefreshCw} tone="violet" />
                        </div>
                        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                            <div className="rounded-lg border border-border bg-card p-4"><h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><span className="h-2 w-2 rounded-full bg-sky-500" />New users</h2><ChartContainer className="mt-4 h-[260px] w-full" config={audienceConfig}><LineChart data={data.charts.new_users} margin={{ left: 8, right: 8, top: 8 }}><CartesianGrid vertical={false} /><XAxis dataKey="month" tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} width={30} /><ChartTooltip content={<ChartTooltipContent />} /><Line type="monotone" dataKey="value" stroke="var(--color-value)" strokeWidth={2.5} dot={{ r: 3 }} /></LineChart></ChartContainer></div>
                            <div className="rounded-lg border border-border bg-card p-4"><h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><span className="h-2 w-2 rounded-full bg-emerald-500" />Subscription status</h2><StatusList items={data.subscription_statuses} emptyText="No subscriptions yet." /></div>
                        </div>
                    </TabsContent>

                    <TabsContent value="content" className="space-y-4 m-0">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5"><Metric label="Videos" value={summary.total_videos} note="Published catalog videos" icon={Tv} tone="sky" /><Metric label="Audio" value={summary.total_audios} note="Published audio items" icon={Headphones} tone="violet" /><Metric label="Series" value={summary.total_series} note="Series in catalog" icon={Clapperboard} tone="amber" /><Metric label="Live channels" value={summary.total_live_channels} note="Configured live streams" icon={Radio} tone="emerald" /><Metric label="PPV events" value={summary.total_ppv_events} note="Pay-per-view events" icon={BadgeDollarSign} tone="rose" /></div>
                        <div className="rounded-lg border border-border bg-card p-4"><h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><span className="h-2 w-2 rounded-full bg-amber-500" />Subscriptions started</h2><ChartContainer className="mt-4 h-[280px] w-full" config={subscriptionsConfig}><BarChart data={data.charts.subscriptions_started} margin={{ left: 8, right: 8, top: 8 }}><CartesianGrid vertical={false} /><XAxis dataKey="month" tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} width={30} /><ChartTooltip content={<ChartTooltipContent />} /><Bar dataKey="value" fill="var(--color-value)" radius={4} /></BarChart></ChartContainer></div>
                    </TabsContent>

                    <TabsContent value="support" className="space-y-4 m-0"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Metric label="Open workload" value={summary.open_tickets} note="Open and in-progress tickets" icon={AlertTriangle} tone="amber" /><Metric label="High priority" value={summary.high_priority_tickets} note="Open or in-progress high priority tickets" icon={AlertTriangle} tone="rose" /></div><div className="rounded-lg border border-border bg-card p-4"><h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><span className="h-2 w-2 rounded-full bg-rose-500" />Ticket status</h2><StatusList items={data.ticket_statuses} emptyText="No support tickets yet." /></div></TabsContent>
                </Tabs>
            )}
        </div>
    );
}