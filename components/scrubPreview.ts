import type Hls from "hls.js";
import { authorizePlaybackRequest } from "@/lib/playback-authorization";
import { createSpriteTrack } from "./scrubSprites";

export function createScrubPreview(parent: HTMLElement, src: string, isHls: boolean, keyToken?: string) {
    const popup = document.createElement("div");
    popup.hidden = true;
    const sprites = isHls ? createSpriteTrack(src) : undefined;
    popup.className = "vp-scrub-preview";
    popup.setAttribute("aria-hidden", "true");
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    const frame = document.createElement("canvas");
    frame.width = 320;
    frame.height = 180;
    frame.hidden = true;
    const context = frame.getContext("2d");
    const label = document.createElement("span");
    popup.append(frame, label);
    parent.append(popup);

    let stream: Hls | undefined;
    let disposed = false;
    let started = false;
    let target = 0;
    let requested: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let animation = 0;
    let usingSprites = false;

    function seek() {
        if (disposed || usingSprites || popup.hidden || video.seeking || !Number.isFinite(video.duration) || requested === target) return;
        requested = target;
        video.currentTime = Math.min(requested, Math.max(0, video.duration - 0.05));
    }

    video.onloadedmetadata = seek;
    video.onseeked = () => {
        if (disposed || usingSprites || popup.hidden) return;
        if (context && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
            const scale = Math.min(frame.width / video.videoWidth, frame.height / video.videoHeight);
            const width = video.videoWidth * scale;
            const height = video.videoHeight * scale;
            context.clearRect(0, 0, frame.width, frame.height);
            context.drawImage(video, (frame.width - width) / 2, (frame.height - height) / 2, width, height);
            frame.hidden = false;
        }
        if (requested !== target) seek();
    };

    async function load() {
        if (!isHls || (!keyToken && video.canPlayType("application/vnd.apple.mpegurl"))) {
            video.src = src;
            return;
        }
        const { default: Hls } = await import("hls.js");
        if (disposed || !Hls.isSupported()) return;
        stream = new Hls({
            startLevel: 0,
            startPosition: target,
            maxBufferLength: 2,
            maxMaxBufferLength: 4,
            backBufferLength: 2,
            xhrSetup(request, url) {
                request.open("GET", authorizePlaybackRequest(url, src), true);
                const targetUrl = new URL(url, location.href);
                if (keyToken && targetUrl.origin === new URL(src, location.href).origin
                    && targetUrl.pathname.includes("/drm/key/")) {
                    request.setRequestHeader("Authorization", `Bearer ${keyToken}`);
                }
            },
        });
        stream.loadSource(src);
        stream.attachMedia(video);
    }

    function scheduleFrame() {
        if (animation || disposed || popup.hidden) return;
        animation = requestAnimationFrame(() => {
            animation = 0;
            usingSprites = sprites?.draw(target, frame, scheduleFrame) ?? false;
            if (usingSprites) return;
            if (!started) {
                started = true;
                void load().catch(() => { started = false; });
            } else if (!timer) timer = setTimeout(() => {
                timer = undefined;
                seek();
            }, 100);
        });
    }

    return {
        show(seconds: number, time: string, clientX: number, top: number) {
            const bounds = parent.getBoundingClientRect();
            popup.hidden = false;
            label.textContent = time;
            const half = popup.offsetWidth / 2;
            popup.style.left = `${Math.max(half, Math.min(clientX - bounds.left, bounds.width - half))}px`;
            popup.style.bottom = `${bounds.bottom - top + 8}px`;
            target = seconds;
            scheduleFrame();
        },
        hide() {
            cancelAnimationFrame(animation);
            animation = 0;
            clearTimeout(timer);
            timer = undefined;
            popup.hidden = true;
            requested = undefined;
        },
        dispose() {
            disposed = true;
            cancelAnimationFrame(animation);
            sprites?.dispose();
            clearTimeout(timer);
            stream?.destroy();
            video.removeAttribute("src");
            video.load();
            popup.remove();
        },
    };
}