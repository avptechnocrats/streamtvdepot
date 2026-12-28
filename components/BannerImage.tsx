"use client";

import { getImageProps } from "next/image";
import { useEffect, useState } from "react";
import { canOptimizeImage } from "@/lib/media-cdn";

export function bannerImageSource(src: string) {
    const { props } = getImageProps({
        src,
        alt: "",
        width: 1920,
        height: 1080,
        sizes: "100vw",
        unoptimized: !canOptimizeImage(src),
    });
    return { src: props.src, srcSet: props.srcSet, sizes: props.sizes };
}

interface BannerImageProps {
    src: string;
    alt: string;
    active: boolean;
    /** The slide shown next, fetched early so the transition has artwork ready. */
    upcoming?: boolean;
    className?: string;
}

/** Stacked slides all sit in the viewport, so native lazy loading would fetch every one at once. */
export default function BannerImage({ src, alt, active, upcoming = false, className }: BannerImageProps) {
    const [requested, setRequested] = useState(active);

    useEffect(() => {
        if (active || upcoming) setRequested(true);
    }, [active, upcoming]);

    return (
        <img
            {...(requested ? bannerImageSource(src) : undefined)}
            alt={alt}
            width={1920}
            height={1080}
            fetchPriority={active ? "high" : "low"}
            decoding="async"
            className={className}
        />
    );
}
