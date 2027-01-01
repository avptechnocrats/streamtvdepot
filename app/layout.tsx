import type { Metadata } from "next";
import "./globals.css";
import Providers from "@/components/Providers";
import AppShell from "@/components/AppShell";
import { fetchStorefrontShell } from "@/lib/server/storefront";
import { prefsToCssVars, resolveInitialPrefs } from "@/lib/theme-prefs";
import { DEFAULT_THEME_ID, getThemeById, THEMES } from "@/themes/registry";

const bundledLogoUrl = process.env.NEXT_PUBLIC_CLIENT_LOGO?.trim();

export async function generateMetadata(): Promise<Metadata> {
    const { siteSettings } = await fetchStorefrontShell();
    const title = siteSettings?.site_title || "StreamTVDepot";
    const desc = siteSettings?.tagline || "Watch movies, TV shows and live channels.";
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
                <Providers initialTheme={shell.theme} initialSiteSettings={shell.siteSettings}>
                    <AppShell initialMenus={shell.menus}>{children}</AppShell>
                </Providers>
            </body>
        </html>
    );
}
