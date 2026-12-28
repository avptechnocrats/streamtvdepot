/**
 * Live TV Channels API Service
 */

import publicApiClient from "./public-client";

// ─── Constants ────────────────────────────────────────────────────────────────

export const LIVE_TV_SOURCES = [
    { value: "rtmp", label: "Encoder or Streaming Software – RTMP" },
    { value: "srt", label: "Encoder or Streaming Software – SRT" },
    { value: "external", label: "External Live Feed (M3U8 / HLS)" },
] as const;

export type LiveTvSource = (typeof LIVE_TV_SOURCES)[number]["value"];

// ─── Types ────────────────────────────────────────────────────────────────────

export interface LiveTvThumbnails {
    square?: string | null;  // 1:1
    banner: string | null;    // 16:9
    portrait: string | null;  // 2:3
    wide: string | null;      // 3:2
}

export interface LiveTvChannelOut {
    id: string;
    client_id: string;
    title: string;
    slug: string;
    description: string | null;
    categories: string[];
    region?: string[];
    language: string[];
    source: LiveTvSource;
    stream_url: string | null;
    stream_status: "idle" | "live" | "error";
    /** True when playback must go through authorizeLivePlayback (signed CDN cookies, server-side ads). */
    managed_playback?: boolean;
    thumbnails: LiveTvThumbnails;
    is_active: boolean;
    is_featured: boolean;
    is_live: boolean;
    geo_fencing: { blocked_countries: string[] };
    access_type: "free" | "subscription" | "pay_per_view";
    subscription_plan_ids: string[];
    created_at: string;
    updated_at: string;
}

// ─── Service functions ────────────────────────────────────────────────────────

export async function listLiveTvChannels(params?: {
    search?: string;
    page?: number;
    page_size?: number;
}): Promise<LiveTvChannelOut[]> {
    const res = await publicApiClient.get<LiveTvChannelOut[]>("/live-streams", { params });
    return res.data;
}

export async function getLiveTvChannel(id: string): Promise<LiveTvChannelOut> {
    const res = await publicApiClient.get<LiveTvChannelOut>(`/live-streams/${id}`);
    return res.data;
}

// ─── EPG Types ────────────────────────────────────────────────────────────────

export interface EpgProgram {
    id: string;
    channel_id: string;
    video_id?: string | null;
    title: string;
    description: string | null;
    start_time: string;   // ISO-8601 UTC
    end_time: string;     // ISO-8601 UTC
    duration_minutes: number;
    category: string | null;
    rating: string | null;
    thumbnail_url: string | null;
    playout_mode: "schedule" | "loop";
}

export interface ChannelEpgResponse {
    channel_id: string;
    programs: EpgProgram[];
}

export type EpgChannel = Pick<LiveTvChannelOut, "id" | "title" | "source" | "is_live" | "thumbnails">;

export async function listEpgChannels(date: string, days = 2, signal?: AbortSignal): Promise<EpgChannel[]> {
    const res = await publicApiClient.get<EpgChannel[]>("/live-streams/epg-channels", {
        params: { date, days }, signal,
    });
    return res.data;
}

let activeEpgRequests = 0;
const epgWaiters: Array<() => void> = [];

async function acquireEpgSlot(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    if (activeEpgRequests < 3) {
        activeEpgRequests += 1;
        return;
    }
    await new Promise<void>((resolve, reject) => {
        const start = () => {
            signal?.removeEventListener("abort", abort);
            resolve();
        };
        const abort = () => {
            const index = epgWaiters.indexOf(start);
            if (index >= 0) epgWaiters.splice(index, 1);
            reject(signal?.reason);
        };
        epgWaiters.push(start);
        signal?.addEventListener("abort", abort, { once: true });
    });
}

function releaseEpgSlot() {
    const next = epgWaiters.shift();
    if (next) next();
    else activeEpgRequests -= 1;
}

export async function getChannelEpg(
    channelId: string,
    date?: string,   // YYYY-MM-DD, defaults to today
    days = 1,
    signal?: AbortSignal,
): Promise<ChannelEpgResponse> {
    const params: Record<string, string | number> = { days };
    if (date) params.date = date;
    await acquireEpgSlot(signal);
    try {
        const res = await publicApiClient.get<ChannelEpgResponse>(
            `/live-streams/${channelId}/epg`,
            { params, signal },
        );
        return res.data;
    } finally {
        releaseEpgSlot();
    }
}
