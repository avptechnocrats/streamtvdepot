type SpriteCue = { start: number; end: number; file: string; left: number; top: number; width: number; height: number };

function readCues(track: TextTrack): SpriteCue[] {
    const cues: SpriteCue[] = [];
    for (const cue of Array.from(track.cues ?? [])) {
        const match = /^(sprite_\d{4,6}\.webp)#xywh=(\d+),(\d+),(\d+),(\d+)$/.exec((cue as VTTCue).text.trim());
        if (!match) return [];
        const [, file, left, top, width, height] = match;
        cues.push({ start: cue.startTime, end: cue.endTime, file, left: +left, top: +top, width: +width, height: +height });
    }
    return cues;
}

export function createSpriteTrack(src: string) {
    const url = new URL(src, location.href);
    if (!/\/media\/stream\/[\da-f-]{36}\/manifest\.m3u8$/i.test(url.pathname)) return;
    const asset = (file: string) => {
        const resource = new URL(`thumbnails/${file}`, url);
        resource.search = url.search;
        return resource.href;
    };
    const owner = document.createElement("video");
    owner.crossOrigin = "anonymous";
    const track = document.createElement("track");
    track.kind = "metadata";
    const sheets = new Map<string, HTMLImageElement>();
    const deadlines = new Map<HTMLImageElement, ReturnType<typeof setTimeout>>();
    let disposed = false;
    let cues: SpriteCue[] = [];
    let waiting: (() => void) | undefined;
    let ready = false;

    function release(image: HTMLImageElement) {
        clearTimeout(deadlines.get(image));
        deadlines.delete(image);
        image.onload = image.onerror = null;
        image.removeAttribute("src");
    }

    function sheet(file: string) {
        const cached = sheets.get(file);
        if (cached) {
            sheets.delete(file);
            sheets.set(file, cached);
            return cached;
        }
        if (sheets.size >= 3) {
            const oldest = sheets.keys().next().value;
            if (oldest) {
                release(sheets.get(oldest)!);
                sheets.delete(oldest);
            }
        }
        const image = new Image();
        image.decoding = "async";
        const refresh = () => {
            clearTimeout(deadlines.get(image));
            deadlines.delete(image);
            waiting?.();
        };
        deadlines.set(image, setTimeout(refresh, 1500));
        image.onload = image.onerror = refresh;
        sheets.set(file, image);
        image.src = asset(file);
        return image;
    }

    function finish() {
        if (ready || disposed) return;
        ready = true;
        clearTimeout(timeout);
        cues = readCues(track.track);
        if (cues.length) sheet(cues[0].file);
        waiting?.();
    }
    const timeout = setTimeout(finish, 4000);
    track.onload = track.onerror = finish;
    track.src = asset("thumbnails.vtt");
    owner.append(track);
    track.track.mode = "hidden";

    return {
        draw(seconds: number, frame: HTMLCanvasElement, retry: () => void) {
            waiting = undefined;
            if (disposed) return false;
            if (!ready) {
                waiting = retry;
                return true;
            }
            if (!cues.length) return false;
            let low = 0;
            let high = cues.length - 1;
            while (low < high) {
                const middle = Math.floor((low + high) / 2);
                if (cues[middle].end <= seconds) low = middle + 1;
                else high = middle;
            }
            const cue = cues[low];
            const image = sheet(cue.file);
            if (!image.complete) {
                waiting = retry;
                return deadlines.has(image);
            }
            const context = frame.getContext("2d");
            if (!context || !image.naturalWidth) return false;
            context.drawImage(image, cue.left, cue.top, cue.width, cue.height, 0, 0, frame.width, frame.height);
            frame.hidden = false;
            const neighbor = cue.top < cue.height ? cues[low - 10] : cue.top >= cue.height * 9 ? cues[low + 10] : undefined;
            if (neighbor && neighbor.file !== cue.file) sheet(neighbor.file);
            return true;
        },
        dispose() {
            disposed = true;
            waiting = undefined;
            clearTimeout(timeout);
            track.onload = track.onerror = null;
            track.remove();
            for (const image of sheets.values()) release(image);
            sheets.clear();
        },
    };
}