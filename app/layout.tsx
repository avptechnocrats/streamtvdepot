import type { Metadata } from "next";
import Script from "next/script";
import { headers } from "next/headers";
import "./globals.css";
import Providers from "@/components/Providers";
import AppShell from "@/components/AppShell";
import { fetchStorefrontShell } from "@/lib/server/storefront";
import { prefsToCssVars, resolveInitialPrefs } from "@/lib/theme-prefs";
import { DEFAULT_THEME_ID, getThemeById, THEMES } from "@/themes/registry";

const bundledLogoUrl = process.env.NEXT_PUBLIC_CLIENT_LOGO?.trim();

async function fetchSiteTitle(): Promise<{ title: string; desc: string }> {
    try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL;
        // Production deployments use CLIENT_SLUG env; preview mode reads the
        // header injected by middleware from the request subdomain.
        const headersList = await headers();
        const slug = process.env.CLIENT_SLUG || headersList.get("x-client-slug");
        if (!apiUrl || !slug) throw new Error("Missing env");
        const res = await fetch(`${apiUrl}/public/site-settings?slug=${slug}`, {
            next: { revalidate: 3600 },
        });
        if (!res.ok) throw new Error("Bad response");
        const data = await res.json();
        return {
            title: data.site_title || "StreamTVDepot",
            desc: data.tagline || "Watch movies, TV shows and live channels.",
        };
    } catch {
        return { title: "StreamTVDepot", desc: "Watch movies, TV shows and live channels." };
    }
}

export async function generateMetadata(): Promise<Metadata> {
    const { title, desc } = await fetchSiteTitle();
    return {
        title: { template: `%s | ${title}`, default: `${title} — ${desc}` },
        description: desc,
    };
}

export default async function RootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const shell = await fetchStorefrontShell();
    const theme = getThemeById(shell.theme?.theme_id ?? DEFAULT_THEME_ID);
    const prefs = shell.theme
        ? resolveInitialPrefs(shell.theme, THEMES.find((item) => item.id === shell.theme?.theme_id))
        : undefined;

    return (
        <html
            lang="en"
            data-theme={theme.dataTheme}
            data-radius={prefs?.radius}
            style={prefs && (prefsToCssVars(prefs) as React.CSSProperties)}
            suppressHydrationWarning
        >
            <head>
                {bundledLogoUrl && <link rel="preload" as="image" href={bundledLogoUrl} fetchPriority="high" />}
            </head>
            <body>
                {/*
                  * Google IMA3 SDK — required by videojs-ima for VAST / VPAID / VMAP ads.
                  * strategy="afterInteractive" loads it after hydration; the VideoPlayer
                  * component waits for window.google?.ima to exist before calling player.ima().
                  */}
                <Script
                    src="https://imasdk.googleapis.com/js/sdkloader/ima3.js"
                    strategy="afterInteractive"
                />
                <Providers initialTheme={shell.theme} initialSiteSettings={shell.siteSettings}>
                    <AppShell initialMenus={shell.menus}>{children}</AppShell>
                </Providers>
            </body>
        </html>
    );
}
