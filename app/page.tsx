import type { Metadata } from "next";
import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import ThemeRenderer from "@/components/ThemeRenderer";
import { fetchSliderVideos } from "@/lib/server/storefront";
import { HOME_BANNER_QUERY_KEY } from "@/lib/services/videos";

export const metadata: Metadata = {
    title: "Home",
    description: "Watch the latest movies, TV shows and live channels on StreamTVDepot.",
};

export default async function HomePage() {
    const videos = await fetchSliderVideos();
    const queryClient = new QueryClient();
    if (videos) queryClient.setQueryData(HOME_BANNER_QUERY_KEY, videos);

    return (
        <HydrationBoundary state={dehydrate(queryClient)}>
            <ThemeRenderer />
        </HydrationBoundary>
    );
}
