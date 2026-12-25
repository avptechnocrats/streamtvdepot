import apiClient from "../client";
import { ENDPOINTS } from "../endpoints";

export interface AdminDashboardChartPoint {
    month: string;
    value: number;
}

export interface AdminDashboardAnalyticsOut {
    months: Array<{
        year: number;
        month: number;
        key: string;
        label: string;
    }>;
    widgets: {
        plans: number;
        users: number;
        live_tv: number;
        themes: number;
        tickets: number;
    };
    charts: {
        users: AdminDashboardChartPoint[];
        videos: AdminDashboardChartPoint[];
        transactions: AdminDashboardChartPoint[];
    };
}

export interface AdminReportsOut {
    months: Array<{ year: number; month: number; key: string; label: string }>;
    revenue_by_currency: Array<{ currency: string; amount: number }>;
    payment_statuses: Record<string, number>;
    subscription_statuses: Record<string, number>;
    ticket_statuses: Record<string, number>;
    summary: {
        total_users: number;
        active_subscriptions: number;
        auto_renewing_subscriptions: number;
        total_videos: number;
        total_audios: number;
        total_series: number;
        total_live_channels: number;
        total_ppv_events: number;
        open_tickets: number;
        high_priority_tickets: number;
    };
    charts: {
        revenue: AdminDashboardChartPoint[];
        new_users: AdminDashboardChartPoint[];
        subscriptions_started: AdminDashboardChartPoint[];
    };
}

export async function fetchAdminDashboardAnalytics(months = 6): Promise<AdminDashboardAnalyticsOut> {
    const { data } = await apiClient.get<AdminDashboardAnalyticsOut>(ENDPOINTS.admin.dashboardAnalytics, {
        params: { months },
    });
    return data;
}

export async function fetchAdminReports(months = 6): Promise<AdminReportsOut> {
    const { data } = await apiClient.get<AdminReportsOut>(ENDPOINTS.admin.reports, {
        params: { months },
    });
    return data;
}

export type AnalyticsContentType = "all" | "video" | "episode" | "live_stream" | "ppv_event";
export interface ContentAnalyticsItem {
    content_id: string;
    content_type: Exclude<AnalyticsContentType, "all">;
    title: string;
    starts: number;
    viewers: number;
    watch_seconds: number;
    completions: number;
    error_sessions: number;
    buffers: number;
    peak_live_sessions: number | null;
}
export interface ContentAnalyticsOut {
    period_start: string;
    period_end: string;
    summary: { starts: number; signed_in_viewers: number; watch_seconds: number; error_sessions: number; startup_failures: number; buffers: number; vod_starts: number; completions: number; peak_live_sessions: number };
    items: ContentAnalyticsItem[];
    total: number;
    page: number;
    page_size: number;
    daily: Array<{ date: string; starts: number }>;
    platforms: Array<{ platform: string; starts: number }>;
    countries: Array<{ country: string; starts: number }>;
}
export async function fetchContentAnalytics(params: { days: number; content_type: AnalyticsContentType; search: string; page: number; page_size?: number }): Promise<ContentAnalyticsOut> {
    const { data } = await apiClient.get<ContentAnalyticsOut>(ENDPOINTS.admin.contentAnalytics, { params });
    return data;
}