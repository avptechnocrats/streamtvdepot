import type { NextConfig } from "next";
import path from "path";

const MEDIA_CDN_HOST = process.env.NEXT_PUBLIC_MEDIA_CDN_HOST?.trim() || "dl8tsfs5d3hbb.cloudfront.net";

const nextConfig: NextConfig = {
    headers() {
        return [{ source: "/reset-password", headers: [
            { key: "Referrer-Policy", value: "no-referrer" },
        ] }];
    },
    // output: "standalone",
    env: { NEXT_PUBLIC_MEDIA_CDN_HOST: MEDIA_CDN_HOST },
    images: {
        // A wildcard here would turn the optimizer into an open proxy.
        remotePatterns: [{ protocol: "https", hostname: MEDIA_CDN_HOST }],
        maximumRedirects: 0,
        deviceSizes: [640, 828, 1080, 1280, 1920],
        imageSizes: [128, 256, 384, 512],
        // Uploads get a new UUID per file, so a resized copy never goes stale.
        minimumCacheTTL: 2_678_400,
        maximumDiskCacheSize: 2_000_000_000,
    },
    turbopack: {
        root: path.resolve(__dirname),
    },

};

export default nextConfig;
