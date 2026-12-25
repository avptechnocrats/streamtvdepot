export type AnalyticsContentType = "video" | "episode" | "live_stream" | "ppv_event";

function accessToken(): string | null {
    try { return localStorage.getItem("sv_access_token"); } catch { return null; }
}

export class PlaybackAnalytics {
    private readonly sessionId = globalThis.crypto?.randomUUID
        ? Promise.resolve(globalThis.crypto.randomUUID())
        : fetch("/api/public/playback-analytics/session").then(response => {
            if (!response.ok) throw new Error("Unable to create analytics session");
            return response.json() as Promise<{ session_id: string }>;
        }).then(data => data.session_id);
    private readonly authenticated = Boolean(accessToken());
    private started = false;
    private sequence = 0;
    private playingSince: number | null = null;
    private watchedMs = 0;
    private position = 0;
    private duration = 0;
    private completed = false;
    private errors = 0;
    private buffers = 0;
    private buffering = false;
    private timer: ReturnType<typeof setInterval> | null = null;

    constructor(private readonly contentId: string, private readonly contentType: AnalyticsContentType) {
        void this.sessionId.catch(() => undefined);
    }

    play() {
        this.started = true;
        this.buffering = false;
        if (this.playingSince === null) this.playingSince = Date.now();
        if (!this.timer) this.timer = setInterval(() => this.send(), 30_000);
        this.send();
    }

    pause() {
        this.accumulate();
        this.stopTimer();
        this.send();
    }

    wait() {
        if (this.started && !this.buffering) this.buffers = Math.min(1000, this.buffers + 1);
        this.buffering = true;
        this.accumulate();
        this.stopTimer();
        this.send();
    }

    progress(position: number, duration: number) {
        if (Number.isFinite(position)) this.position = Math.min(604800, Math.max(this.position, Math.floor(position)));
        if (Number.isFinite(duration)) this.duration = Math.min(604800, Math.max(0, Math.floor(duration)));
    }

    end() {
        this.completed = true;
        this.pause();
    }

    error() {
        this.errors = Math.min(1000, this.errors + 1);
        this.pause();
    }

    close() {
        this.accumulate();
        this.stopTimer();
        if (this.started || this.errors) this.send();
    }

    private accumulate() {
        if (this.playingSince !== null) {
            this.watchedMs += Math.max(0, Date.now() - this.playingSince);
            this.playingSince = null;
        }
    }

    private stopTimer() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }

    private send() {
        if (!this.started && !this.errors) return;
        const watchedMs = this.watchedMs + (this.playingSince === null ? 0 : Math.max(0, Date.now() - this.playingSince));
        const snapshot = {
            content_type: this.contentType, content_id: this.contentId,
            sequence: ++this.sequence, playing: this.playingSince !== null,
            platform: "web", started: this.started, watch_seconds: Math.min(86400, Math.floor(watchedMs / 1000)),
            max_position_seconds: this.position, duration_seconds: this.duration, completed: this.completed,
            error_count: this.errors, buffer_count: this.buffers,
        };
        const token = this.authenticated ? accessToken() : null;
        void this.sessionId.then(sessionId => fetch("/api/public/playback-analytics", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: JSON.stringify({ ...snapshot, session_id: sessionId }),
            keepalive: true,
        })).catch(() => undefined);
    }
}