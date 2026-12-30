"use client";

import { useEffect, useRef } from "react";
import { useTheme } from "@/hooks/use-theme";
import { useUserPrefs } from "@/hooks/use-user-prefs";
import { fetchThemeSettings } from "@/lib/services";
import { toThemePrefs } from "@/lib/theme-prefs";

export function useThemeSettings() {
    const { setSiteTheme } = useTheme();
    const { prefsReady, setPrefs, markPrefsReady } = useUserPrefs();
    const applied = useRef(false);

    useEffect(() => {
        if (prefsReady || applied.current) return;
        applied.current = true;

        fetchThemeSettings()
            .then((s) => {
                setSiteTheme(s.theme_id);
                setPrefs(toThemePrefs(s));
            })
            .catch(() => {
                // Silently fall back to localStorage values already loaded
            })
            .finally(() => {
                markPrefsReady();
            });
    }, [prefsReady, setSiteTheme, setPrefs, markPrefsReady]);
}
