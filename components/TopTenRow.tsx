"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { listVideos, matchesAccessType } from "@/lib/services/videos";
import { PosterCard } from "@/themes/ember/ContentRow";
import { useRowScroll } from "@/hooks/use-row-scroll";
import ContentRowSkeleton from "@/components/ContentRowSkeleton";

export default function TopTenRow({ contentClassification, title = "Top 10 Movies of the Month", accessType }: { contentClassification?: string; title?: string; accessType?: string }) {
    const { data = [], isLoading, isError } = useQuery({
        queryKey: ["home-top-ten", contentClassification, accessType],
        queryFn: () => listVideos({ sort_by: "rating", page_size: accessType ? 50 : 10, content_classification: contentClassification }),
        staleTime: 60_000,
        retry: 1,
    });
    const videos = Array.from(
        new Map(
            data
                .filter(video =>
                    (!contentClassification || video.content_classification === contentClassification) &&
                    matchesAccessType(video.access_type, accessType)
                )
                .map(video => [video.id, video])
        ).values()
    ).slice(0, 10);
    const { scrollRef: rail, canScrollLeft, canScrollRight } = useRowScroll(videos.length);
    if (isLoading) return <div className="pt-8 pb-2"><ContentRowSkeleton count={10} variant="ranked" /></div>;
    if (isError || !videos.length) return null;
    return <section aria-label="Top 10 content" className="storefront-row pt-8 pb-2">
        <h2 className="mb-3 text-lg font-semibold md:text-xl">{title}</h2>
        <div className="relative group [--rank-poster-width:9rem] sm:[--rank-poster-width:9.5rem] lg:[--rank-poster-width:10rem] [--row-artwork-height:13.5rem] sm:[--row-artwork-height:14.25rem] lg:[--row-artwork-height:15rem]">
            <button type="button" aria-label="Previous top 10 titles" title="Previous top 10 titles" disabled={!canScrollLeft} onClick={() => rail.current?.scrollBy({ left: -480, behavior: "smooth" })} className="storefront-row-arrow -left-3"><ChevronLeft size={18} /></button>
            <div ref={rail} className="pointer-events-none flex gap-5 overflow-x-auto scrollbar-hide pt-32 pb-64 sm:gap-6" style={{ marginTop: -124, marginBottom: -248 }}>
                {videos.map((video, index) => <PosterCard key={video.id} rank={index + 1} movie={{ id: video.id, title: video.title, image: video.thumbnails.video_h_thumbnail || video.thumbnails.video_w_thumbnail || video.thumbnails.video_banner || "/images/hero-banner.jpg", year: String(new Date(video.publish_at || video.created_at).getUTCFullYear()), rating: video.rating != null ? `★ ${video.rating.toFixed(1)}` : "", categories: video.categories ?? (video.category ? [video.category] : []), ageRating: video.age_rating, duration: video.duration, classification: video.content_classification, description: video.short_description || video.long_description, accessType: video.access_type, subscriptionPlanIds: video.subscription_plan_ids }} />)}
            </div>
            <button type="button" aria-label="Next top 10 titles" title="Next top 10 titles" disabled={!canScrollRight} onClick={() => rail.current?.scrollBy({ left: 480, behavior: "smooth" })} className="storefront-row-arrow -right-3"><ChevronRight size={18} /></button>
        </div>
    </section>;
}