import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
    headers() {
        return [{ source: "/reset-password", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] }];
    },
    output: "standalone",
    images: {
        // Allow importing local images from public/
        unoptimized: false,
    },
    turbopack: {
        root: path.resolve(__dirname),
    },
};

export default nextConfig;
