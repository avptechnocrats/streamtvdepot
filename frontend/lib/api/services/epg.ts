/**
 * EPG (Electronic Program Guide) API Service
 */

import apiClient from "../client";
import { ENDPOINTS } from "../endpoints";
import { listLiveTvChannels, type LiveTvChannelOut } from "./live-tv";

// ─── Types ────────────────────────────────────────────────────────────────────

export type EPGChannelSummary = LiveTvChannelOut;

export interface EPGProgramOut {
    id: string;
    client_id: string;
    channel_id: string;
    video_id: string | null;
    title: string;
    description: string | null;
    start_time: string;   // ISO-8601 UTC
    end_time: string;     // ISO-8601 UTC
    duration_minutes: number;
    category: string | null;
    rating: string | null;
    thumbnail_url: string | null;
    sort_order: number;
    playout_mode: "schedule" | "loop";
    created_at: string;
    updated_at: string;
}

export interface EPGProgramCreate {
    video_id?: string | null;
    title: string;
    description?: string | null;
    start_time: string;   // ISO-8601 UTC
    duration_minutes: number;
    category?: string | null;
    rating?: string | null;
    thumbnail_url?: string | null;
    sort_order?: number;
}

export interface EPGProgramUpdate {
    video_id?: string | null;
    title?: string;
    description?: string | null;
    start_time?: string;
    duration_minutes?: number;
    category?: string | null;
    rating?: string | null;
    thumbnail_url?: string | null;
    sort_order?: number;
}

export interface EPGReorderItem {
    id: string;
    sort_order: number;
}

export interface EPGImportResult {
    imported: number;
    skipped: number;
    errors: string[];
}

// Batch schedule save

export interface EPGScheduleProgramItem {
    id?: string | null;
    video_id?: string | null;
    title: string;
    description?: string | null;
    duration_minutes: number;
    category?: string | null;
    rating?: string | null;
    thumbnail_url?: string | null;
}

export interface EPGScheduleSave {
    schedule_start: string;   // ISO-8601 UTC — start of first program
    playout_mode: "schedule" | "loop";
    programs: EPGScheduleProgramItem[];
}

// ─── Service Functions ────────────────────────────────────────────────────────

/** List all live TV channels available for EPG management. */
export async function listEPGChannels(search?: string): Promise<EPGChannelSummary[]> {
    const channels: EPGChannelSummary[] = [];
    const pageSize = 100;
    for (let page = 1; ; page++) {
        const batch = await listLiveTvChannels({ search: search?.trim() || undefined, page, page_size: pageSize });
        channels.push(...batch);
        if (batch.length < pageSize) return channels;
    }
}

/** List external channels that have saved EPG programmes. */
export async function listEPGAvailability(): Promise<string[]> {
    const res = await apiClient.get<string[]>(ENDPOINTS.admin.epgAvailability);
    return res.data;
}

/** List programs for a channel, optionally filtered to a specific date (YYYY-MM-DD). */
export async function listEPGPrograms(
    channelId: string,
    date?: string,
): Promise<EPGProgramOut[]> {
    const res = await apiClient.get<EPGProgramOut[]>(ENDPOINTS.admin.epgPrograms(channelId), {
        params: date ? { date } : undefined,
    });
    return res.data;
}

export async function listEPGTimeline(channelId: string, date: string): Promise<EPGProgramOut[]> {
    const res = await apiClient.get<{ programs: EPGProgramOut[] }>(
        ENDPOINTS.admin.epgTimeline(channelId),
        { params: { date, days: 3 } },
    );
    return res.data.programs;
}

/** Create a single EPG program. end_time is calculated server-side. */
export async function createEPGProgram(
    channelId: string,
    payload: EPGProgramCreate,
): Promise<EPGProgramOut> {
    const res = await apiClient.post<EPGProgramOut>(
        ENDPOINTS.admin.epgPrograms(channelId),
        payload,
    );
    return res.data;
}

/** Update an EPG program. */
export async function updateEPGProgram(
    programId: string,
    payload: EPGProgramUpdate,
): Promise<EPGProgramOut> {
    const res = await apiClient.put<EPGProgramOut>(
        ENDPOINTS.admin.epgProgram(programId),
        payload,
    );
    return res.data;
}

/** Delete an EPG program. */
export async function deleteEPGProgram(programId: string): Promise<void> {
    await apiClient.delete(ENDPOINTS.admin.epgProgram(programId));
}

/** Bulk reorder programs (drag-drop). Returns updated programs in new order. */
export async function reorderEPGPrograms(
    channelId: string,
    items: EPGReorderItem[],
): Promise<EPGProgramOut[]> {
    const res = await apiClient.post<EPGProgramOut[]>(
        ENDPOINTS.admin.epgReorder(channelId),
        items,
    );
    return res.data;
}

/**
 * Import programs from an XMLTV file or public HTTP(S) URL.
 * @param replace - when true, existing programs for the channel are cleared first
 */
export async function importEPGXMLTV(
    channelId: string,
    source: File | string,
    replace = false,
): Promise<EPGImportResult> {
    const form = new FormData();
    if (typeof source === "string") form.append("url", source.trim());
    else form.append("file", source);
    const res = await apiClient.post<EPGImportResult>(
        ENDPOINTS.admin.epgImport(channelId),
        form,
        {
            params: { replace },
            headers: { "Content-Type": "multipart/form-data" },
        },
    );
    return res.data;
}

/** Refresh a channel's saved XMLTV feed and replace its current guide. */
export async function refreshEPGXMLTV(channelId: string): Promise<EPGImportResult> {
    const res = await apiClient.post<EPGImportResult>(ENDPOINTS.admin.epgRefresh(channelId));
    return res.data;
}

/**
 * Batch-save a full schedule for a channel.
 * Replaces all existing programs on the same calendar date as schedule_start.
 * Returns saved programs in sequential order.
 */
export async function saveEPGSchedule(
    channelId: string,
    payload: EPGScheduleSave,
): Promise<EPGProgramOut[]> {
    const res = await apiClient.post<EPGProgramOut[]>(
        ENDPOINTS.admin.epgSchedule(channelId),
        payload,
    );
    return res.data;
}
