"use client";

import { useLayoutEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Radio } from "lucide-react";
import { listLiveTvChannels, type LiveTvChannelOut } from "@/lib/services/live-tv";
import { useRowScroll } from "@/hooks/use-row-scroll";
import { Skeleton } from "@/components/ui/skeleton";
import MediaImage from "@/components/MediaImage";

function ChannelLogo({ channel }: { channel: LiveTvChannelOut }) {
    const [failed, setFailed] = useState(false);
    const image = channel.thumbnails.square || channel.thumbnails.wide || channel.thumbnails.banner || channel.thumbnails.portrait;
    return <Link href={`/tv-shows/${channel.id}`} aria-label={`Watch ${channel.title}`} title={channel.title} className="group/channel shrink-0 w-[6.358rem] sm:w-[6.936rem] lg:w-[7.514rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <div className="flex aspect-square w-full items-center justify-center rounded-[6px] bg-card transition-transform duration-300 ease-out group-hover/channel:-translate-y-1 group-focus-visible/channel:-translate-y-1 motion-reduce:transform-none motion-reduce:transition-none">
            {image && !failed ? <MediaImage src={image} alt={channel.title} width={120} height={120} className={`h-full w-full rounded-[6px] ${channel.thumbnails.square ? "object-cover" : "object-contain"}`} onError={() => setFailed(true)} /> : <span className="text-xl font-semibold text-muted-foreground">{channel.title.split(/\s+/).map(word => word[0]).slice(0, 3).join("")}</span>}
        </div>
        {/* <p className="mt-2 truncate text-xs font-medium text-muted-foreground transition-colors group-hover/channel:text-foreground group-focus-visible/channel:text-foreground">
            {channel.title}
        </p> */}
    </Link>;
}

export default function LiveTvLogoRow() {
    const { data = [], isLoading, isError } = useQuery({ queryKey: ["home-live-tv-logos"], queryFn: () => listLiveTvChannels({ page_size: 100 }), staleTime: 60_000, retry: 1 });
    const channels = data.filter(channel => channel.is_active);
    const [skeletonCount, setSkeletonCount] = useState(6);
    const { scrollRef: rail, canScrollLeft, canScrollRight } = useRowScroll(channels.length || skeletonCount);

    useLayoutEffect(() => {
        const row = rail.current;
        if (!row || !isLoading) return;

        const updateSkeletonCount = () => {
            const card = row.querySelector<HTMLElement>("[data-live-tv-skeleton]");
            if (!card) return;
            const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
            const count = Math.max(1, Math.floor((row.clientWidth + gap) / (card.offsetWidth + gap)));
            setSkeletonCount(previous => previous === count ? previous : count);
        };

        updateSkeletonCount();
        const frame = requestAnimationFrame(updateSkeletonCount);
        const observer = new ResizeObserver(updateSkeletonCount);
        observer.observe(row);
        return () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
        };
    }, [isLoading, rail]);

    if (isError || (!isLoading && !channels.length)) return null;

    return <section aria-label="Live TV channels" className="storefront-row pt-14 pb-2">
        <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
                <Radio size={17} className="text-primary" /><h2 className="text-lg font-semibold">Live TV Channels</h2>
            </div>
            <Link href="/tv-shows" className="text-xs font-bold text-foreground hover:text-primary transition-colors">View All <ChevronRight size={12} className="inline -mt-0.5" /></Link>
        </div>
        <div className="relative group [--row-artwork-height:6.358rem] sm:[--row-artwork-height:6.936rem] lg:[--row-artwork-height:7.514rem] [--row-artwork-offset:8px]">
            <button type="button" aria-label="Previous channels" title="Previous channels" disabled={!canScrollLeft} onClick={() => rail.current?.scrollBy({ left: -320, behavior: "smooth" })} className="storefront-row-arrow -left-3"><ChevronLeft size={18} /></button>
            <div ref={rail} aria-busy={isLoading} className="flex gap-5 sm:gap-6 overflow-x-auto scrollbar-hide pt-2 pb-2 -mt-2">
                {isLoading
                    ? Array.from({ length: skeletonCount }, (_, index) => <Skeleton key={index} data-live-tv-skeleton aria-hidden="true" className="aspect-square w-[6.358rem] shrink-0 rounded-[6px] sm:w-[6.936rem] lg:w-[7.514rem]" />)
                    : channels.map(channel => <ChannelLogo key={`${channel.id}:${JSON.stringify(channel.thumbnails)}`} channel={channel} />)}
            </div>
            <button type="button" aria-label="Next channels" title="Next channels" disabled={!canScrollRight} onClick={() => rail.current?.scrollBy({ left: 320, behavior: "smooth" })} className="storefront-row-arrow -right-3"><ChevronRight size={18} /></button>
        </div>
    </section>;
}