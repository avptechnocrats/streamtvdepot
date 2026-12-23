// Shared by the server layout and the client providers, so no "use client" here.
import type { UserPrefs } from "@/hooks/use-user-prefs";
import type { ThemeSettingsPayload } from "@/lib/services/theme-settings";
import type { ThemeDefinition } from "@/themes/types";

export const DEFAULT_PREFS: UserPrefs = {
    accentColor: "gold",
    radius: "sharp",
    radiusSize: 16,
    bannerStyle: "static",
    cardStyle: "default",
};

const ACCENT_MAP: Record<UserPrefs["accentColor"], { hsl: string; g1: string; g2: string; g3: string }> = {
    gold: { hsl: "40 90% 55%", g1: "hsl(40 90% 55%)", g2: "hsl(45 100% 70%)", g3: "hsl(35 80% 50%)" },
    cyan: { hsl: "190 90% 50%", g1: "hsl(190 90% 50%)", g2: "hsl(195 100% 65%)", g3: "hsl(185 80% 42%)" },
    orange: { hsl: "20 100% 55%", g1: "hsl(20 100% 55%)", g2: "hsl(35 100% 65%)", g3: "hsl(10 90% 48%)" },
    green: { hsl: "152 60% 45%", g1: "hsl(152 60% 45%)", g2: "hsl(160 70% 60%)", g3: "hsl(145 55% 38%)" },
    purple: { hsl: "270 70% 60%", g1: "hsl(270 70% 60%)", g2: "hsl(280 80% 72%)", g3: "hsl(260 65% 52%)" },
    rose: { hsl: "340 80% 55%", g1: "hsl(340 80% 55%)", g2: "hsl(350 90% 68%)", g3: "hsl(330 75% 48%)" },
};

const RADIUS_MAP: Record<UserPrefs["radius"], string> = {
    sharp: "0.125rem",
    rounded: "1rem",
};

export function toThemePrefs(s: ThemeSettingsPayload) {
    return {
        radius: s.radius,
        radiusSize: typeof s.radius_size === "number" && Number.isFinite(s.radius_size)
            ? Math.min(64, Math.max(0, s.radius_size))
            : 16,
        bannerStyle: s.banner_style,
        cardStyle: s.card_style,
    };
}

export function resolveInitialPrefs(s: ThemeSettingsPayload, theme?: ThemeDefinition): UserPrefs {
    return {
        ...DEFAULT_PREFS,
        ...(theme && { accentColor: theme.nativeAccent, ...theme.defaultPrefs }),
        ...toThemePrefs(s),
    };
}

export function prefsToCssVars(prefs: UserPrefs): Record<string, string> {
    const a = ACCENT_MAP[prefs.accentColor];
    return {
        "--primary": a.hsl,
        "--accent": a.hsl,
        "--ring": a.hsl,
        "--gold": a.hsl,
        "--sidebar-primary": a.hsl,
        "--gradient-primary-1": a.g1,
        "--gradient-primary-2": a.g2,
        "--gradient-primary-3": a.g3,
        "--radius": prefs.radius === "rounded" ? `${prefs.radiusSize}px` : RADIUS_MAP[prefs.radius],
    };
}
