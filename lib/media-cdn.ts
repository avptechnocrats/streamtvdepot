/** Matches the optimizer's allowlist in next.config.ts, which also sets this variable. */
export function canOptimizeImage(src: string): boolean {
    return src.startsWith(`https://${process.env.NEXT_PUBLIC_MEDIA_CDN_HOST}/`) || src.startsWith("/images/");
}
