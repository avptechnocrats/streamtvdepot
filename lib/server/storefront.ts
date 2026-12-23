import { headers } from "next/headers";
import type { PublicActiveMenus } from "@/lib/services/menus";
import type { PublicSiteSettings } from "@/lib/services/site-settings";
import type { ThemeSettingsPayload } from "@/lib/services/theme-settings";
import type { VideoOut } from "@/lib/services/videos";

const REVALIDATE_SECONDS = 60;
const TIMEOUT_MS = 3000;

/** Returns null on any failure so the browser falls back to fetching the data itself. */
async function fetchPublic<T>(path: string, params: Record<string, string> = {}, geoScoped = false): Promise<T | null> {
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
            signal: AbortSignal.timeout(TIMEOUT_MS),
            // Never cache per-geo responses: the headers are caller-controlled and rights differ by country.
            ...(Object.keys(upstreamHeaders).length
                ? { cache: "no-store" as const }
                : { next: { revalidate: REVALIDATE_SECONDS } }),
        });
        return response.ok ? (await response.json()) as T : null;
    } catch {
        return null;
    }
}

export async function fetchStorefrontShell() {
    const [theme, siteSettings, menus] = await Promise.all([
        fetchPublic<ThemeSettingsPayload>("theme-settings"),
        fetchPublic<PublicSiteSettings>("site-settings"),
        fetchPublic<PublicActiveMenus>("menus/active"),
    ]);
    return { theme, siteSettings, menus };
}

export function fetchSliderVideos() {
    return fetchPublic<VideoOut[]>("videos", { is_slider: "true", page_size: "10" }, true);
}
