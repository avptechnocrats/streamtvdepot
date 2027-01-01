"use client";

import { useState } from "react";
import { isAxiosError } from "axios";
import { SessionProvider } from "next-auth/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { UserPrefsProvider, useUserPrefs } from "@/hooks/use-user-prefs";
import { ThemeProvider } from "@/hooks/use-theme";
import { AuthProvider } from "@/hooks/use-auth";
import { SiteSettingsProvider } from "@/hooks/use-site-settings";
import { resolveInitialPrefs } from "@/lib/theme-prefs";
import type { PublicSiteSettings } from "@/lib/services/site-settings";
import type { ThemeSettingsPayload } from "@/lib/services/theme-settings";
import { THEMES } from "@/themes/registry";
import type { ThemeDefinition } from "@/themes/types";

/**
 * Bridges the two independent contexts:
 * When the user picks a new theme, its nativeAccent (+ any defaultPrefs) are
 * automatically pushed into UserPrefs so inline-style overrides stay consistent.
 * This component must live *inside* UserPrefsProvider.
 */
function ThemeProviderWithSync({ children, initialThemeId }: { children: React.ReactNode; initialThemeId?: string }) {
    const { setPrefs } = useUserPrefs();

    const handleThemeChange = (theme: ThemeDefinition) => {
        setPrefs({
            accentColor: theme.nativeAccent,
            ...theme.defaultPrefs,
        });
    };

    return (
        <ThemeProvider onThemeChange={handleThemeChange} initialThemeId={initialThemeId}>
            {children}
        </ThemeProvider>
    );
}

interface ProvidersProps {
    children: React.ReactNode;
    initialTheme: ThemeSettingsPayload | null;
    initialSiteSettings: PublicSiteSettings | null;
}

/** Retrying a 4xx only delays the "not found" or "no access" screen. */
function shouldRetry(failureCount: number, error: unknown): boolean {
    const status = isAxiosError(error) ? error.response?.status : undefined;
    if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) return false;
    return failureCount < 2;
}

export default function Providers({ children, initialTheme, initialSiteSettings }: ProvidersProps) {
    const [queryClient] = useState(() => new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: shouldRetry } },
    }));
    const theme = THEMES.find((item) => item.id === initialTheme?.theme_id);
    const initialPrefs = initialTheme ? resolveInitialPrefs(initialTheme, theme) : undefined;

    return (
        <SessionProvider>
            <AuthProvider>
                <SiteSettingsProvider initialSettings={initialSiteSettings}>
                    <UserPrefsProvider initialPrefs={initialPrefs}>
                        <ThemeProviderWithSync initialThemeId={theme?.id}>
                            <QueryClientProvider client={queryClient}>
                                <TooltipProvider>
                                    <Toaster />
                                    <Sonner />
                                    {children}
                                </TooltipProvider>
                            </QueryClientProvider>
                        </ThemeProviderWithSync>
                    </UserPrefsProvider>
                </SiteSettingsProvider>
            </AuthProvider>
        </SessionProvider>
    );
}
