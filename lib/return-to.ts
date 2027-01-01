const PLACEHOLDER_ORIGIN = "http://storefront.invalid";

/** Same-site path for a post-login or post-payment redirect; anything else becomes "/". */
export function safeReturnTo(value: string | null | undefined): string {
    if (!value?.startsWith("/")) return "/";
    try {
        // Parsing catches forms a prefix check misses, such as "/\evil.com" and "/<tab>/evil.com".
        const url = new URL(value, PLACEHOLDER_ORIGIN);
        const path = `${url.pathname}${url.search}${url.hash}`;
        return url.origin === PLACEHOLDER_ORIGIN && !path.startsWith("//") ? path : "/";
    } catch {
        return "/";
    }
}
