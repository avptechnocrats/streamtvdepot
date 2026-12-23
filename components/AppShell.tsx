"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { HOME_BANNER_QUERY_KEY } from "@/hooks/use-banner-videos";
import { useThemeSettings } from "@/hooks/use-theme-settings";
import { useTheme } from "@/hooks/use-theme";
import { useUserPrefs } from "@/hooks/use-user-prefs";
import { useSiteSettings } from "@/hooks/use-site-settings";
import TenantMaintenanceScreen from "@/components/TenantMaintenanceScreen";
import { checkTenantAvailability } from "@/lib/services/tenant-status";
import { fetchPublicActiveMenus, type PublicActiveMenus } from "@/lib/services/menus";
import { homeVideoRowsQueryOptions } from "@/lib/services/home-contents";
import { listSliderVideos } from "@/lib/services/videos";

export default function AppShell({ children, initialMenus }: { children: React.ReactNode; initialMenus: PublicActiveMenus | null }) {
    useThemeSettings();
    const { activeTheme } = useTheme();
    const { prefsReady } = useUserPrefs();
    const { isLoading: settingsLoading } = useSiteSettings();
    const queryClient = useQueryClient();
    const pathname = usePathname();
    const { isPending: menusLoading } = useQuery({
        queryKey: ["active-menus"],
        queryFn: () => fetchPublicActiveMenus().catch(() =>
            queryClient.getQueryData<PublicActiveMenus>(["active-menus"]) ?? { header: null, footer: null }
        ),
        initialData: initialMenus ?? undefined,
        initialDataUpdatedAt: 0,
        staleTime: 60_000,
    });
    const { Navbar, Footer } = activeTheme.components;
    const [isTenantInactive, setIsTenantInactive] = useState(false);
    const [mounted, setMounted] = useState(false);

    useEffect(() => setMounted(true), []);

    useEffect(() => {
        if (pathname !== "/") return;
        void queryClient.query({ queryKey: HOME_BANNER_QUERY_KEY, queryFn: listSliderVideos, staleTime: 5 * 60_000, retry: 1 }).catch(() => undefined);
        void queryClient.query(homeVideoRowsQueryOptions(1)).catch(() => undefined);
    }, [pathname, queryClient]);

    useEffect(() => {
        let cancelled = false;

        checkTenantAvailability().then((result) => {
            if (!cancelled) {
                setIsTenantInactive(result.inactive);
            }
        });

        return () => {
            cancelled = true;
        };
    }, []);

    if (isTenantInactive) {
        return <TenantMaintenanceScreen />;
    }

    // Only the home page is server-rendered; other routes render their content after mount.
    const loading = !prefsReady || settingsLoading || menusLoading || (!mounted && pathname !== "/");
    return (
        <div className="min-h-screen bg-background">
            <Navbar />
            {loading ? (
                <main role="status" aria-label="Loading site" aria-busy="true" className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-4 text-muted-foreground">
                    <Loader2 size={32} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    <span className="text-sm font-medium">Loading...</span>
                </main>
            ) : (
                <>
                    {children}
                    <Footer />
                </>
            )}
        </div>
    );
}
