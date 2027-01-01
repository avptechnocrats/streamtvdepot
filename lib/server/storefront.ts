import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import type { PublicBanner } from "@/lib/services/banners";
import type { Category } from "@/lib/services/categories";
import { HOME_CONTENT_ITEMS_PER_ROW, HOME_ROWS_PER_PAGE, type HomeContentsResponse } from "@/lib/services/home-contents";
import type { LiveTvChannelOut } from "@/lib/services/live-tv";
import type { PublicActiveMenus } from "@/lib/services/menus";
import type { PublicSiteSettings, SocialAuthConfigOut } from "@/lib/services/site-settings";
import type { SeriesItem } from "@/lib/services/series";
import type { ThemeSettingsPayload } from "@/lib/services/theme-settings";
import type { VideoOut } from "@/lib/services/videos";

const REVALIDATE_SECONDS = 60;
const TIMEOUT_MS = 3000;
/** Streamed requests do not block the page, and giving up early makes the browser repeat them. */
const STREAMED_TIMEOUT_MS = 10_000;

/** Returns null on any failure so the browser falls back to fetching the data itself. */
async function fetchPublic<T>(path: string, params: Record<string, string> = {}, geoScoped = false, timeoutMs = TIMEOUT_MS, noStore = false): Promise<T | null> {
    // Outside the try block so Next.js can still detect dynamic rendering.
    const requestHeaders = await headers();
    const apiUrl = process.env.NEXT_PUBLIC_API_URL;
    const slug = process.env.CLIENT_SLUG || requestHeaders.get("x-client-slug");
    if (!apiUrl || !slug) return null;

    const upstreamHeaders: Record<string, string> = {};
    if (geoScoped) {
        for (const name of ["x-geo-country", "x-geo-auth"]) {
            const value = requestHeaders.get(name);
            if (value) upstreamHeaders[name] = value;
        }
    }

    try {
        const response = await fetch(`${apiUrl}/public/${path}?${new URLSearchParams({ ...params, slug })}`, {
            headers: upstreamHeaders,
            signal: AbortSignal.timeout(timeoutMs),
            // Never cache per-geo responses: the headers are caller-controlled and rights differ by country.
            ...(noStore || Object.keys(upstreamHeaders).length
                ? { cache: "no-store" as const }
                : { next: { revalidate: REVALIDATE_SECONDS } }),
        });
        return response.ok ? (await response.json()) as T : null;
    } catch {
        return null;
    }
}

export function fetchLoginAuthConfig() {
    return fetchPublic<SocialAuthConfigOut>("auth/config/social-auth", {}, false, TIMEOUT_MS, true);
}

/** Cached per request: the root layout and its metadata both need it. */
export const fetchStorefrontShell = cache(async () => {
    const [theme, siteSettings, menus] = await Promise.all([
        fetchPublic<ThemeSettingsPayload>("theme-settings"),
        fetchPublic<PublicSiteSettings>("site-settings"),
        fetchPublic<PublicActiveMenus>("menus/active"),
    ]);
    return { theme, siteSettings, menus };
});

function titleMetadata(title: string, description: string | null | undefined, image: string | null | undefined): Metadata {
    const summary = description?.trim().slice(0, 200) || undefined;
    return {
        title,
        ...(summary && { description: summary }),
        openGraph: {
            title,
            description: summary,
            type: "website",
            ...(image && /^https?:\/\//i.test(image) && { images: [image] }),
        },
        twitter: { card: "summary_large_image" },
    };
}

export async function fetchVideoMetadata(id: string): Promise<Metadata> {
    const video = await fetchPublic<VideoOut>(`video/${encodeURIComponent(id)}`);
    if (!video) return { title: "Movie Details" };
    return titleMetadata(
        video.seo?.meta_title || video.title,
        video.seo?.meta_description || video.short_description || video.long_description,
        video.seo?.og_image_url || video.thumbnails?.video_banner || video.thumbnails?.video_w_thumbnail,
    );
}

export async function fetchSeriesMetadata(id: string): Promise<Metadata> {
    const series = await fetchPublic<SeriesItem>(`series/${encodeURIComponent(id)}`);
    if (!series) return { title: "Series Details" };
    return titleMetadata(series.title, series.description, series.thumbnails?.video_banner || series.thumbnail_url);
}

/** Rejects on failure so a streamed query falls back to the browser's own request. */
async function requirePublic<T>(path: string, params: Record<string, string>, geoScoped = false): Promise<T> {
    const data = await fetchPublic<T>(path, params, geoScoped, STREAMED_TIMEOUT_MS);
    if (data === null) throw new Error(`Storefront request failed: ${path}`);
    return data;
}

/** Home data is inlined into the HTML, so blank the bulky fields its cards never read. */
function toCard<T extends object>(item: T): T {
    const { short_description, long_description } = item as Partial<VideoOut>;
    return {
        ...item,
        cast_crew: [],
        related_video_ids: [],
        long_description: short_description ? null : long_description ?? null,
    };
}

export async function fetchHomeVideos(params: Record<string, string>): Promise<VideoOut[]> {
    const videos = await requirePublic<VideoOut[]>("videos", { ...params, page_size: "10" }, true);
    return videos.map(toCard);
}

export async function fetchHomeRows(page: number): Promise<HomeContentsResponse> {
    const data = await requirePublic<HomeContentsResponse>("home-contents", {
        content_type: "video",
        page: String(page),
        page_size: String(HOME_ROWS_PER_PAGE),
        items_per_row: String(HOME_CONTENT_ITEMS_PER_ROW),
    }, true);
    return { ...data, rows: data.rows.map(row => ({ ...row, items: row.items.map(toCard) })) };
}

export async function fetchHomeChannels(): Promise<LiveTvChannelOut[]> {
    const channels = await requirePublic<LiveTvChannelOut[]>("live-streams", { page_size: "100" }, true);
    return channels.map(channel => ({ ...channel, description: null, stream_url: null }));
}

export function fetchHomeBanners() {
    return requirePublic<PublicBanner[]>("banners", { page: "/" });
}

export function fetchVideoCategories() {
    return requirePublic<Category[]>("categories", { content_type: "video" });
}
