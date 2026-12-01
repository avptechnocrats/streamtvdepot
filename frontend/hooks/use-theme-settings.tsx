"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useTheme } from "@/hooks/use-theme";
import { useUserPrefs } from "@/hooks/use-user-prefs";
import { fetchThemeSettings } from "@/lib/api";

/**
 * Fetches the admin-saved theme settings from /api/v1/admin/theme-settings
 * and applies them to the theme + user-prefs contexts.
 *
 * Call this hook once at the top of ThemeRenderer (or any page that should
 * reflect the server-saved settings). Falls back silently to whatever is
 * already in localStorage if the API call fails (e.g. not authenticated).
 */
export function useThemeSettings() {
    const { setSiteTheme } = useTheme();
    const { setPrefs, markPrefsReady } = useUserPrefs();
    const pathname = usePathname();
    const applied = useRef(false);

    useEffect(() => {
        const isClientAdminPage = pathname === "/admin" || pathname.startsWith("/admin/") || pathname === "/setup";
        if (!isClientAdminPage || localStorage.getItem("sv_role") !== "clientAdmin" || !localStorage.getItem("sv_access_token")) {
            applied.current = false;
            markPrefsReady();
            return;
        }
        if (applied.current) return;
        applied.current = true;

        fetchThemeSettings()
            .then((s) => {
                setSiteTheme(s.theme_id);
                setPrefs({
                    radius: s.radius,
                    radiusSize: s.radius_size ?? 16,
                    bannerStyle: s.banner_style,
                    cardStyle: s.card_style,
                });
            })
            .catch(() => {
                // Silently fall back to localStorage values already loaded
            })
            .finally(() => {
                markPrefsReady();
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pathname]);
}
