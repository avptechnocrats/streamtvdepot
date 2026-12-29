"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Palette, Film, Layers, Grid2x2, ExternalLink, ArrowRight, Users, CalendarDays, Ticket, Receipt, Radio, LifeBuoy } from "lucide-react";
import { useTheme } from "@/hooks/use-theme";
import { useAdminAuth } from "@/hooks/use-admin-auth";
import { getAdminFirstName } from "@/lib/admin-auth";
import {
    fetchAdminDashboardAnalytics,
    fetchSuperadminDashboardAnalytics,
    getCurrentRolePermissions,
    listAudios,
    listLiveTvChannels,
    listPpvEvents,
    listSeries,
    listUsers,
    listVideos,
    type SuperadminDashboardChartPoint,
} from "@/lib/api";
import { TOKEN_KEYS } from "@/lib/api/client";
import { getClientSlugFromAccessToken } from "@/lib/admin-auth";
import {
    CartesianGrid,
    Area,
    AreaChart,
    Line,
    LineChart,
    Bar,
    BarChart,
    XAxis,
    YAxis,
} from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type RecentContent = { id: string; title: string; created_at: string; type: string; href: string };

async function fetchRecentContent(): Promise<RecentContent[]> {
    const recentPpv = async () => {
        let page = 1;
        let items: Awaited<ReturnType<typeof listPpvEvents>>;
        let latest: RecentContent[] = [];
        do {
            items = await listPpvEvents({ page, page_size: 100 });
            latest = [...latest, ...items.map(item => ({ id: item.id, title: item.title, created_at: item.created_at, type: "PPV event", href: "/admin/content/ppv-events" }))]
                .sort((first, second) => Date.parse(second.created_at) - Date.parse(first.created_at))
                .slice(0, 5);
            page += 1;
        } while (items.length === 100);
        return latest;
    };
    const [videos, audios, series, channels, events] = await Promise.all([
        listVideos({ page: 1, page_size: 5 }),
        listAudios({ page: 1, page_size: 5 }),
        listSeries({ page: 1, page_size: 5 }),
        listLiveTvChannels({ page: 1, page_size: 5 }),
        recentPpv(),
    ]);
    return [
        ...videos.map(item => ({ id: item.id, title: item.title, created_at: item.created_at, type: "Video", href: "/admin/content/videos" })),
        ...audios.map(item => ({ id: item.id, title: item.title, created_at: item.created_at, type: "Audio", href: "/admin/content/audios" })),
        ...series.map(item => ({ id: item.id, title: item.title, created_at: item.created_at, type: "Series", href: "/admin/content/series" })),
        ...channels.map(item => ({ id: item.id, title: item.title, created_at: item.created_at, type: "Live TV", href: "/admin/content/live-tv" })),
        ...events,
    ].sort((first, second) => Date.parse(second.created_at) - Date.parse(first.created_at)).slice(0, 5);
}

function recentDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

interface SuperadminTopStats {
    plans: number | null;
    clients: number | null;
    invoices: number | null;
    demoBookings: number | null;
    tickets: number | null;
}

interface ClientAdminTopStats {
    plans: number | null;
    users: number | null;
    liveTv: number | null;
    themes: number | null;
    tickets: number | null;
}

const STAT_ICON_CLASSES: Record<string, string> = {
    Plans: "bg-violet-600 text-white",
    Users: "bg-sky-600 text-white",
    "Live TV": "bg-rose-600 text-white",
    Themes: "bg-emerald-600 text-white",
    Tickets: "bg-amber-500 text-white",
    Clients: "bg-cyan-600 text-white",
    Invoices: "bg-teal-600 text-white",
    "Demo Bookings": "bg-orange-600 text-white",
    "Available Themes": "bg-emerald-600 text-white",
    "Site Default Theme": "bg-fuchsia-600 text-white",
    "Content Rows": "bg-indigo-600 text-white",
    "Browse Categories": "bg-blue-600 text-white",
};

function StatIcon({ label, Icon }: { label: string; Icon: React.ElementType }) {
    return (
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-lg shadow-sm ${STAT_ICON_CLASSES[label] ?? "bg-primary text-primary-foreground"}`}>
            <Icon size={28} strokeWidth={2.25} aria-hidden="true" />
        </div>
    );
}

function ClientAdminDashboard() {
    const { themes, activeTheme } = useTheme();
    const { session } = useAdminAuth();
    const firstName = getAdminFirstName(session);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const { data: analytics, isLoading, isError, refetch } = useQuery({
        queryKey: ["client-admin-dashboard", session?.email, session?.loginAt, 6],
        queryFn: () => fetchAdminDashboardAnalytics(6),
        enabled: !!session,
    });
    const permissions = useQuery({
        queryKey: ["dashboard-permissions", session?.email, session?.loginAt],
        queryFn: getCurrentRolePermissions,
        enabled: !!session,
    });
    const canViewContent = permissions.data?.includes("*") || permissions.data?.includes("content.view");
    const canViewUsers = permissions.data?.includes("*") || permissions.data?.includes("audience.manage");
    const recentContent = useQuery({
        queryKey: ["dashboard-recent-content", session?.email, session?.loginAt],
        queryFn: fetchRecentContent,
        enabled: !!session && !!canViewContent,
    });
    const recentUsers = useQuery({
        queryKey: ["dashboard-recent-users", session?.email, session?.loginAt],
        queryFn: () => listUsers({ page: 1, page_size: 5 }),
        enabled: !!session && !!canViewUsers,
    });
    const stats: ClientAdminTopStats = {
        plans: analytics?.widgets.plans ?? null,
        users: analytics?.widgets.users ?? null,
        liveTv: analytics?.widgets.live_tv ?? null,
        themes: themes.length,
        tickets: analytics?.widgets.tickets ?? null,
    };
    const usersChart = analytics?.charts.users ?? [];
    const videosChart = analytics?.charts.videos ?? [];
    const transactionsChart = analytics?.charts.transactions ?? [];

    const usersLineColor = "#0284c7";
    const videosBarColor = "#059669";
    const transactionsLineColor = "#d97706";

    // Build preview URL from the client_slug embedded in the access token
    useEffect(() => {
        if (typeof window === "undefined") return;
        const token = localStorage.getItem(TOKEN_KEYS.access);
        if (!token) return;
        const slug = getClientSlugFromAccessToken(token);
        if (slug) setPreviewUrl(`https://${slug}.preview.streamtvdepot.com`);
    }, []);

    const cardData = [
        { label: "Plans", value: stats.plans !== null ? stats.plans.toLocaleString() : "-", icon: Layers, desc: "Active client plans", card: "border-violet-200 bg-violet-50/60 dark:border-violet-900 dark:bg-violet-950/30", iconStyle: "bg-violet-100 text-violet-700 dark:bg-violet-900/60 dark:text-violet-300" },
        { label: "Users", value: stats.users !== null ? stats.users.toLocaleString() : "-", icon: Users, desc: "Registered end users", card: "border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/30", iconStyle: "bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-300" },
        { label: "Live TV", value: stats.liveTv !== null ? stats.liveTv.toLocaleString() : "-", icon: Radio, desc: "Live channels", card: "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30", iconStyle: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300" },
        { label: "Themes", value: stats.themes !== null ? stats.themes.toLocaleString() : "-", icon: Palette, desc: "Available theme variants", card: "border-amber-200 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/30", iconStyle: "bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300" },
        { label: "Tickets", value: stats.tickets !== null ? stats.tickets.toLocaleString() : "-", icon: LifeBuoy, desc: "End-user support tickets", card: "border-rose-200 bg-rose-50/60 dark:border-rose-900 dark:bg-rose-950/30", iconStyle: "bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-300" },
    ];

    return (
        <div className="space-y-7 p-5 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-display font-700 text-foreground">
                        Welcome back, <span className="text-gradient-gold">{firstName}</span>
                    </h1>
                    <p className="text-sm text-muted-foreground mt-1">Manage your client workspace from here.</p>
                </div>
                {/* <a
                    href={previewUrl ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-sm transition-colors self-start ${
                        previewUrl
                            ? "text-muted-foreground hover:text-foreground hover:bg-surface-hover"
                            : "text-muted-foreground/40 cursor-not-allowed pointer-events-none"
                    }`}
                >
                    <ExternalLink size={14} />
                    Preview Site
                </a> */}
            </div>

            {isLoading && <span role="status" className="sr-only">Loading dashboard analytics</span>}
            {isError && !analytics && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
                    <span>Dashboard analytics are unavailable.</span>
                    <Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>
                </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
                {cardData.map(({ label, value, icon: Icon, desc, card, iconStyle }) => (
                    <div key={label} className={`rounded-lg border p-4 ${card}`}>
                        <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold uppercase text-muted-foreground leading-tight">{label}</p>
                            <span className={`rounded-md p-2 ${iconStyle}`}><Icon size={18} aria-hidden="true" /></span>
                        </div>
                        {isLoading && label !== "Themes" ? <Skeleton className="mt-3 h-8 w-16 motion-reduce:animate-none" /> : <p className="mt-3 text-2xl font-display font-700 text-foreground tabular-nums">{value}</p>}
                        <p className="mt-1 text-xs text-muted-foreground">{desc}</p>
                    </div>
                ))}
            </div>

            <div className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-base font-semibold text-foreground">Analytics</h2>
                    <span className="text-xs text-muted-foreground">Last 6 months</span>
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                    <div className="space-y-4 rounded-lg border border-border bg-card p-4">
                        <div className="flex items-center gap-3">
                            <span className="rounded-md bg-sky-100 p-2 text-sky-700 dark:bg-sky-900/60 dark:text-sky-300"><Users size={17} aria-hidden="true" /></span>
                            <div><h3 className="text-sm font-semibold text-foreground">Users</h3><p className="text-xs text-muted-foreground">Monthly activity</p></div>
                        </div>
                        {isLoading ? <Skeleton className="h-[220px] w-full motion-reduce:animate-none" /> : isError && !analytics ? <p className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">Data unavailable</p> : <ChartContainer
                            className="h-[220px] w-full"
                            config={{
                                value: { label: "Users", color: usersLineColor },
                            } satisfies ChartConfig}
                        >
                            <AreaChart data={usersChart} margin={{ left: 4, right: 8, top: 8 }}>
                                <CartesianGrid vertical={false} />
                                <XAxis dataKey="month" tickLine={false} axisLine={false} />
                                <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={22} />
                                <ChartTooltip content={<ChartTooltipContent />} />
                                <Area type="monotone" dataKey="value" stroke="var(--color-value)" fill="var(--color-value)" fillOpacity={0.12} strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                            </AreaChart>
                        </ChartContainer>}
                    </div>

                    <div className="space-y-4 rounded-lg border border-border bg-card p-4">
                        <div className="flex items-center gap-3">
                            <span className="rounded-md bg-emerald-100 p-2 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300"><Film size={17} aria-hidden="true" /></span>
                            <div><h3 className="text-sm font-semibold text-foreground">Videos</h3><p className="text-xs text-muted-foreground">Monthly activity</p></div>
                        </div>
                        {isLoading ? <Skeleton className="h-[220px] w-full motion-reduce:animate-none" /> : isError && !analytics ? <p className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">Data unavailable</p> : <ChartContainer
                            className="h-[220px] w-full"
                            config={{
                                value: { label: "Videos", color: videosBarColor },
                            } satisfies ChartConfig}
                        >
                            <BarChart data={videosChart} margin={{ left: 4, right: 8, top: 8 }}>
                                <CartesianGrid vertical={false} />
                                <XAxis dataKey="month" tickLine={false} axisLine={false} />
                                <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={22} />
                                <ChartTooltip content={<ChartTooltipContent />} />
                                <Bar dataKey="value" fill="var(--color-value)" radius={[4, 4, 0, 0]} maxBarSize={38} />
                            </BarChart>
                        </ChartContainer>}
                    </div>

                    <div className="space-y-4 rounded-lg border border-border bg-card p-4">
                        <div className="flex items-center gap-3">
                            <span className="rounded-md bg-amber-100 p-2 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300"><Receipt size={17} aria-hidden="true" /></span>
                            <div><h3 className="text-sm font-semibold text-foreground">Transactions</h3><p className="text-xs text-muted-foreground">Successful and pending</p></div>
                        </div>
                        {isLoading ? <Skeleton className="h-[220px] w-full motion-reduce:animate-none" /> : isError && !analytics ? <p className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">Data unavailable</p> : <ChartContainer
                            className="h-[220px] w-full"
                            config={{
                                value: { label: "Transactions", color: transactionsLineColor },
                            } satisfies ChartConfig}
                        >
                            <LineChart data={transactionsChart} margin={{ left: 4, right: 8, top: 8 }}>
                                <CartesianGrid vertical={false} />
                                <XAxis dataKey="month" tickLine={false} axisLine={false} />
                                <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={22} />
                                <ChartTooltip content={<ChartTooltipContent />} />
                                <Line type="monotone" dataKey="value" stroke="var(--color-value)" strokeWidth={2.5} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                            </LineChart>
                        </ChartContainer>}
                    </div>
                </div>
            </div>

            {permissions.isError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground"><span>Recent activity is unavailable.</span><Button variant="outline" size="sm" onClick={() => permissions.refetch()}>Try again</Button></div>}
            {(permissions.isLoading || canViewContent || canViewUsers) && (
                <div className="grid min-w-0 gap-4 xl:grid-cols-2">
                    {(permissions.isLoading || canViewContent) && (
                        <section aria-labelledby="recent-content-heading" className="min-w-0 rounded-lg border border-border bg-card">
                            <div className="flex items-center gap-3 border-b p-4"><span className="rounded-md bg-emerald-100 p-2 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300"><Film size={17} aria-hidden="true" /></span><div><h2 id="recent-content-heading" className="text-sm font-semibold">Latest content</h2><p className="text-xs text-muted-foreground">Recently added</p></div></div>
                            {permissions.isLoading || recentContent.isLoading ? <div role="status" aria-label="Loading latest content" className="space-y-4 p-4">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-9 w-full motion-reduce:animate-none" />)}</div> : recentContent.isError ? <div role="alert" className="flex items-center justify-between gap-3 p-4 text-sm text-muted-foreground"><span>Content is unavailable.</span><Button variant="outline" size="sm" onClick={() => recentContent.refetch()}>Try again</Button></div> : <Table><TableHeader><TableRow><TableHead>Title</TableHead><TableHead>Type</TableHead><TableHead className="whitespace-nowrap">Added</TableHead></TableRow></TableHeader><TableBody>{recentContent.data?.length ? recentContent.data.map(item => <TableRow key={`${item.type}-${item.id}`}><TableCell className="min-w-[140px] font-medium"><Link href={item.href} className="hover:text-primary hover:underline">{item.title}</Link></TableCell><TableCell className="whitespace-nowrap text-muted-foreground">{item.type}</TableCell><TableCell className="whitespace-nowrap text-muted-foreground">{recentDate(item.created_at)}</TableCell></TableRow>) : <TableRow><TableCell colSpan={3} className="py-8 text-center text-muted-foreground">No content added yet.</TableCell></TableRow>}</TableBody></Table>}
                        </section>
                    )}
                    {(permissions.isLoading || canViewUsers) && (
                        <section aria-labelledby="recent-users-heading" className="min-w-0 rounded-lg border border-border bg-card">
                            <div className="flex items-center justify-between gap-3 border-b p-4"><div className="flex items-center gap-3"><span className="rounded-md bg-sky-100 p-2 text-sky-700 dark:bg-sky-900/60 dark:text-sky-300"><Users size={17} aria-hidden="true" /></span><div><h2 id="recent-users-heading" className="text-sm font-semibold">Latest users</h2><p className="text-xs text-muted-foreground">Recently registered</p></div></div>{canViewUsers && <Link href="/admin/users" className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline">View all <ArrowRight size={13} /></Link>}</div>
                            {permissions.isLoading || recentUsers.isLoading ? <div role="status" aria-label="Loading latest users" className="space-y-4 p-4">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-9 w-full motion-reduce:animate-none" />)}</div> : recentUsers.isError ? <div role="alert" className="flex items-center justify-between gap-3 p-4 text-sm text-muted-foreground"><span>Users are unavailable.</span><Button variant="outline" size="sm" onClick={() => recentUsers.refetch()}>Try again</Button></div> : <Table><TableHeader><TableRow><TableHead>User</TableHead><TableHead>Status</TableHead><TableHead className="whitespace-nowrap">Joined</TableHead></TableRow></TableHeader><TableBody>{recentUsers.data?.items.length ? recentUsers.data.items.map(user => <TableRow key={user.id}><TableCell className="min-w-[160px]"><p className="font-medium">{user.full_name || user.email}</p>{user.full_name && <p className="break-all text-xs text-muted-foreground">{user.email}</p>}</TableCell><TableCell><span className={user.is_active ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}>{user.is_active ? "Active" : "Inactive"}</span></TableCell><TableCell className="whitespace-nowrap text-muted-foreground">{recentDate(user.created_at)}</TableCell></TableRow>) : <TableRow><TableCell colSpan={3} className="py-8 text-center text-muted-foreground">No users registered yet.</TableCell></TableRow>}</TableBody></Table>}
                        </section>
                    )}
                </div>
            )}

            <div className="space-y-4">
                <h2 className="text-base font-semibold text-foreground">Active Site Theme</h2>
                <div className="flex flex-col items-start gap-5 rounded-lg border border-border bg-card p-5 sm:flex-row sm:items-center">
                    <div className="w-full sm:w-40 h-16 rounded-lg overflow-hidden flex gap-1 p-2 shrink-0" style={{ background: activeTheme.previewBg }}>
                        <div className="flex-1 rounded-md opacity-80" style={{ background: activeTheme.previewCard }} />
                        <div className="flex-1 rounded-md opacity-80" style={{ background: activeTheme.previewCard }} />
                        <div className="w-1/3 rounded-md" style={{ background: activeTheme.previewAccent }} />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-foreground">{activeTheme.name}</p>
                        <p className="text-xs text-muted-foreground">{activeTheme.description}</p>
                        <div className="flex items-center gap-1.5 pt-1">
                            <div className="w-2.5 h-2.5 rounded-full ring-1 ring-white/10" style={{ background: activeTheme.previewAccent }} />
                            <span className="text-[11px] text-muted-foreground capitalize">{activeTheme.nativeAccent} accent</span>
                        </div>
                    </div>
                    <Link href="/admin/themes" className="text-xs font-medium text-primary hover:text-primary/80 transition-colors flex items-center gap-1 shrink-0">
                        Change <ArrowRight size={12} />
                    </Link>
                </div>
            </div>
        </div>
    );
}

export default function AdminDashboard() {
    const { activeTheme, activeThemeId, siteThemeId, themes } = useTheme();
    const { session, role } = useAdminAuth();
    const firstName = getAdminFirstName(session);
    const [superadminStats, setSuperadminStats] = useState<SuperadminTopStats>({
        plans: null,
        clients: null,
        invoices: null,
        demoBookings: null,
        tickets: null,
    });
    const [clientsChart, setClientsChart] = useState<SuperadminDashboardChartPoint[]>([]);
    const [demoChart, setDemoChart] = useState<SuperadminDashboardChartPoint[]>([]);
    const [invoicesChart, setInvoicesChart] = useState<SuperadminDashboardChartPoint[]>([]);

    const siteTheme = themes.find((t) => t.id === siteThemeId);
    const isLightTheme = activeThemeId === "gold-light";
    const demoBarColor = isLightTheme ? "hsl(170 18% 20%)" : "hsl(188 82% 60%)";
    const invoiceBarColor = isLightTheme ? "hsl(28 16% 18%)" : "hsl(194 72% 74%)";

    if (role === "clientAdmin") {
        return <ClientAdminDashboard />;
    }

    const fetchSuperadminTopStats = useCallback(async () => {
        if (role !== "superadmin") return;
        try {
            const analytics = await fetchSuperadminDashboardAnalytics(6);

            setClientsChart(analytics.charts.clients);
            setDemoChart(analytics.charts.demo_requests);
            setInvoicesChart(analytics.charts.invoices);

            setSuperadminStats({
                plans: analytics.widgets.plans,
                clients: analytics.widgets.clients,
                invoices: analytics.widgets.invoices,
                demoBookings: analytics.widgets.demo_bookings,
                tickets: analytics.widgets.tickets,
            });
        } catch {
            setSuperadminStats({
                plans: null,
                clients: null,
                invoices: null,
                demoBookings: null,
                tickets: null,
            });
            setClientsChart([]);
            setDemoChart([]);
            setInvoicesChart([]);
        }
    }, [role]);

    useEffect(() => {
        fetchSuperadminTopStats();
    }, [fetchSuperadminTopStats]);

    const stats = role === "superadmin"
        ? [
            {
                label: "Plans",
                value: superadminStats.plans !== null ? String(superadminStats.plans) : "-",
                icon: Layers,
                desc: "Total subscription plans",
            },
            {
                label: "Clients",
                value: superadminStats.clients !== null ? String(superadminStats.clients) : "-",
                icon: Users,
                desc: "Total onboarded clients",
            },
            {
                label: "Invoices",
                value: superadminStats.invoices !== null ? String(superadminStats.invoices) : "-",
                icon: Receipt,
                desc: "Total generated invoices",
            },
            {
                label: "Demo Bookings",
                value: superadminStats.demoBookings !== null ? String(superadminStats.demoBookings) : "-",
                icon: CalendarDays,
                desc: "All received demo requests",
            },
            {
                label: "Tickets",
                value: superadminStats.tickets !== null ? String(superadminStats.tickets) : "-",
                icon: Ticket,
                desc: "Client support tickets",
            },
        ]
        : [
            {
                label: "Available Themes",
                value: String(themes.length),
                icon: Palette,
                desc: "Registered in theme registry",
            },
            {
                label: "Site Default Theme",
                value: siteTheme?.name ?? activeTheme.name,
                icon: Film,
                desc: "Admin-set visitor default",
            },
            {
                label: "Content Rows",
                value: "3",
                icon: Layers,
                desc: "Trending · New Releases · Top Rated",
            },
            {
                label: "Browse Categories",
                value: "6",
                icon: Grid2x2,
                desc: "Action · Drama · Sci-Fi · and more",
            },
        ];

    return (
        <div className="p-8 space-y-10">

            {/* Page header */}
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-display font-700 text-foreground">
                        Welcome back, <span className="text-gradient-gold">{firstName}</span> 👋
                    </h1>
                    <p className="text-sm text-muted-foreground mt-1">
                        Manage your StreamTVDepot platform from here.
                    </p>
                </div>
            </div>

            {/* Stats */}
            <div className={`grid grid-cols-1 sm:grid-cols-2 ${role === "superadmin" ? "lg:grid-cols-5" : "lg:grid-cols-4"} gap-4`}>
                {stats.map(({ label, value, icon: Icon, desc }) => (
                    <div key={label} className="bg-card border border-border rounded-xl p-5 space-y-3 hover:border-border/80 transition-colors">
                        <div className="flex items-start justify-between gap-2">
                            <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground leading-tight">
                                {label}
                            </p>
                            <StatIcon label={label} Icon={Icon} />
                        </div>
                        <p className="text-xl font-display font-700 text-foreground truncate">{value}</p>
                        <p className="text-[11px] text-muted-foreground">{desc}</p>
                    </div>
                ))}
            </div>

            {role === "superadmin" && (
                <div className="space-y-4">
                    <h2 className="text-sm font-semibold text-foreground">Analytics (Last 6 Months)</h2>
                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                        <div className="bg-card border border-border rounded-xl p-4 space-y-3">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Clients</p>
                            <ChartContainer
                                className="h-[220px] w-full"
                                config={{
                                    value: {
                                        label: "Clients",
                                        color: "hsl(var(--primary))",
                                    },
                                } satisfies ChartConfig}
                            >
                                <LineChart data={clientsChart} margin={{ left: 4, right: 8, top: 8 }}>
                                    <CartesianGrid vertical={false} />
                                    <XAxis dataKey="month" tickLine={false} axisLine={false} />
                                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={22} />
                                    <ChartTooltip content={<ChartTooltipContent />} />
                                    <Line
                                        type="monotone"
                                        dataKey="value"
                                        stroke="var(--color-value)"
                                        strokeWidth={2.5}
                                        dot={{ r: 3 }}
                                        activeDot={{ r: 5 }}
                                    />
                                </LineChart>
                            </ChartContainer>
                        </div>

                        <div className="bg-card border border-border rounded-xl p-4 space-y-3">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Demo Requests</p>
                            <ChartContainer
                                className="h-[220px] w-full"
                                config={{
                                    value: {
                                        label: "Demo Requests",
                                        color: demoBarColor,
                                    },
                                } satisfies ChartConfig}
                            >
                                <BarChart data={demoChart} margin={{ left: 4, right: 8, top: 8 }}>
                                    <CartesianGrid vertical={false} />
                                    <XAxis dataKey="month" tickLine={false} axisLine={false} />
                                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={22} />
                                    <ChartTooltip content={<ChartTooltipContent />} />
                                    <Bar dataKey="value" fill="var(--color-value)" radius={6} />
                                </BarChart>
                            </ChartContainer>
                        </div>

                        <div className="bg-card border border-border rounded-xl p-4 space-y-3">
                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Invoices</p>
                            <ChartContainer
                                className="h-[220px] w-full"
                                config={{
                                    value: {
                                        label: "Invoices",
                                        color: invoiceBarColor,
                                    },
                                } satisfies ChartConfig}
                            >
                                <BarChart data={invoicesChart} margin={{ left: 4, right: 8, top: 8 }}>
                                    <CartesianGrid vertical={false} />
                                    <XAxis dataKey="month" tickLine={false} axisLine={false} />
                                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={22} />
                                    <ChartTooltip content={<ChartTooltipContent />} />
                                    <Bar dataKey="value" fill="var(--color-value)" radius={6} />
                                </BarChart>
                            </ChartContainer>
                        </div>
                    </div>
                </div>
            )}

            {/* Quick actions */}
            <div className="space-y-4">
                <h2 className="text-sm font-semibold text-foreground">Quick Actions</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">

                    <Link
                        href="/admin/themes"
                        className="group flex items-center gap-4 p-5 bg-card border border-border rounded-xl hover:border-primary/40 hover:bg-primary/5 transition-all"
                    >
                        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center group-hover:bg-primary/20 transition-colors shrink-0">
                            <Palette size={18} className="text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-foreground">Theme Manager</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                                Change the site-wide default theme
                            </p>
                        </div>
                        <ArrowRight size={16} className="text-muted-foreground group-hover:text-primary transition-colors shrink-0" />
                    </Link>

                    <a
                        href="/"
                        target="_blank"
                        className="group flex items-center gap-4 p-5 bg-card border border-border rounded-xl hover:border-primary/40 hover:bg-primary/5 transition-all"
                    >
                        <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center group-hover:bg-primary/20 transition-colors shrink-0">
                            <ExternalLink size={18} className="text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-foreground">Preview Site</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                                Open StreamTVDepot in a new tab
                            </p>
                        </div>
                        <ArrowRight size={16} className="text-muted-foreground group-hover:text-primary transition-colors shrink-0" />
                    </a>
                </div>
            </div>
        </div>
    );
}
