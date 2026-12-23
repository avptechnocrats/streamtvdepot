"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { HOME_CONTENT_ITEMS_PER_ROW } from "@/lib/services/home-contents";
import { useTheme } from "@/hooks/use-theme";
import { WIDER_LANDSCAPE_CARD_WIDTH } from "@/components/VideoHoverPreview";

export default function ContentRowSkeleton({ count = HOME_CONTENT_ITEMS_PER_ROW, variant = "portrait" }: { count?: number; variant?: "portrait" | "landscape" | "wider-landscape" | "featured" | "ranked" }) {
    const { activeTheme } = useTheme();
    const isEmber = activeTheme.id === "ember";
    const ranked = variant === "ranked";
    const featured = variant === "featured" && isEmber;
    const widerLandscape = variant === "wider-landscape";
    const landscape = isEmber && (variant === "landscape" || widerLandscape);
    return (
        <section aria-label="Loading content row" data-skeleton-row className={isEmber || ranked ? "storefront-row [container-type:inline-size] space-y-3" : "[container-type:inline-size] px-6 lg:px-12 space-y-4"}>
            <Skeleton className={`${isEmber || ranked ? "h-7" : "h-6"} w-44 rounded`} />
            <div className={isEmber || ranked ? `flex ${landscape ? "gap-3" : "gap-5 sm:gap-6"} overflow-hidden pt-1 pb-2 px-10 -mx-10` : "flex gap-4 overflow-hidden py-2 px-1"}>
                {Array.from({ length: count }, (_, index) => (
                    <div key={index} data-skeleton-poster className={ranked ? "shrink-0 w-[15rem] sm:w-64 lg:w-[17rem] first:-ml-[61px] sm:first:-ml-[66px] lg:first:-ml-[72px]" : widerLandscape ? `shrink-0 ${WIDER_LANDSCAPE_CARD_WIDTH}` : isEmber ? landscape ? "shrink-0 w-56 sm:w-60 lg:w-64" : "shrink-0 w-44 sm:w-48 lg:w-52" : "content-card shrink-0"}>
                        <div className={ranked ? "ml-24 sm:ml-[104px] lg:ml-28" : undefined}>
                            <Skeleton className={`w-full ${landscape || widerLandscape ? "aspect-video" : "aspect-[2/3]"} rounded-lg`} />
                        </div>
                        {!landscape && !widerLandscape && !featured && <div className={`mt-1.5 px-0.5 ${ranked ? "ml-24 sm:ml-[104px] lg:ml-28" : ""}`}>
                            <Skeleton className={`${ranked ? "h-5" : "h-4"} w-3/4 rounded`} />
                            {!ranked && <Skeleton className="h-4 w-1/2 rounded" />}
                        </div>}
                    </div>
                ))}
            </div>
        </section>
    );
}