import type { Metadata } from "next";
import { defaultShouldDehydrateQuery, dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import ThemeRenderer from "@/components/ThemeRenderer";
import { fetchHomeBanners, fetchHomeChannels, fetchHomeRows, fetchHomeVideos, fetchVideoCategories } from "@/lib/server/storefront";
import { categoriesQueryKey } from "@/lib/services/categories";
import { homeVideoRowsQueryOptions } from "@/lib/services/home-contents";
import { HOME_BANNER_QUERY_KEY } from "@/lib/services/videos";

/** Longest the hero may hold back the page; after that it streams in too. */
const HERO_BUDGET_MS = 1500;
/** Cached rows resolve well within this; slower ones stream in after the hero instead of delaying it. */
const ROWS_BUDGET_MS = 300;

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const metadata: Metadata = {
    title: "Home",
    description: "Watch the latest movies, TV shows and live channels on StreamTVDepot.",
};

export default async function HomePage() {
    const queryClient = new QueryClient({
        defaultOptions: {
            dehydrate: {
                shouldDehydrateQuery: query => defaultShouldDehydrateQuery(query) || query.state.status === "pending",
            },
        },
    });
    const prefetch = (queryKey: readonly unknown[], queryFn: () => Promise<unknown>) =>
        queryClient.query({ queryKey, queryFn }).catch(() => undefined);

    const hero = prefetch(HOME_BANNER_QUERY_KEY, () => fetchHomeVideos({ is_slider: "true" }));
    // The hero goes first: on a cold cache the row requests would compete with it for the API.
    await Promise.race([hero, wait(HERO_BUDGET_MS)]);

    // Keys must match the ones used by the row components.
    const rows = Promise.all([
        prefetch(["home-live-tv-logos"], fetchHomeChannels),
        prefetch(["home-top-ten", undefined, undefined], () => fetchHomeVideos({ sort_by: "rating" })),
        prefetch(["movies-new-releases", undefined, undefined], () => fetchHomeVideos({ sort_by: "latest" })),
        prefetch(["movies-featured", undefined, undefined], () => fetchHomeVideos({ is_featured: "true" })),
        prefetch(["storefront-banners", "/"], fetchHomeBanners),
        prefetch(categoriesQueryKey("video"), fetchVideoCategories),
        queryClient.infiniteQuery(homeVideoRowsQueryOptions(fetchHomeRows)).catch(() => undefined),
    ]);
    await Promise.race([rows, wait(ROWS_BUDGET_MS)]);

    return (
        <HydrationBoundary state={dehydrate(queryClient)}>
            <ThemeRenderer />
        </HydrationBoundary>
    );
}
