import DOMPurify from "dompurify";

/** Browser only: DOMPurify needs a DOM, so on the server this returns an empty string. */
export function sanitizeHtml(html: string): string {
    if (!DOMPurify.isSupported) return "";
    return DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, ADD_ATTR: ["target"] });
}
