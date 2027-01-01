import { Platform } from "react-native";
import { publicApiClient } from "@/api/client";
import { useAuthStore } from "@/store/authStore";

export type AnalyticsContentType = "video" | "episode" | "live_stream" | "ppv_event";

export class PlaybackMetrics {
  private session?: Promise<string>;
  private readonly userId = useAuthStore.getState().user?.id;
  private readonly authenticated = Boolean(useAuthStore.getState().token);
  private started = false;
  private sequence = 0;
  private playingSince: number | null = null;
  private watchedMs = 0;
  private position = 0;
  private lastProgress?: number;
  private duration = 0;
  private completed = false;
  private errors = 0;
  private buffers = 0;
  private buffering = false;
  private resumeAfterBuffer = false;
  private closed = false;
  private unsent = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly contentId: string, private readonly contentType: AnalyticsContentType) {}

  play() {
    if (this.closed || this.playingSince !== null) return;
    this.started = true;
    this.buffering = false;
    this.resumeAfterBuffer = false;
    this.playingSince = Date.now();
    this.timer = setInterval(() => this.send(), 30_000);
    this.send();
  }

  pause() {
    this.resumeAfterBuffer = false;
    if (this.playingSince !== null || this.unsent) this.stopAndSend();
  }

  setBuffering(buffering: boolean) {
    if (this.closed || this.buffering === buffering) return;
    this.buffering = buffering;
    if (!buffering) {
      if (this.resumeAfterBuffer) this.play();
      return;
    }
    this.resumeAfterBuffer = this.playingSince !== null;
    if (!this.started) return;
    this.buffers = Math.min(1000, this.buffers + 1);
    this.stopClock();
    // Reported with the next resume, pause or close instead of during the stall.
    this.unsent = true;
  }

  progress(position: number, duration: number) {
    if (this.closed) return;
    if (Number.isFinite(position)) {
      const previous = this.lastProgress;
      this.lastProgress = position;
      if (this.resumeAfterBuffer && previous !== undefined && position > previous && position - previous <= 3) {
        this.setBuffering(false);
      }
      if (this.contentType !== "live_stream") this.position = Math.min(604800, Math.max(this.position, Math.floor(position)));
    }
    if (this.contentType === "live_stream") return;
    if (Number.isFinite(duration)) this.duration = Math.min(604800, Math.max(0, Math.floor(duration)));
  }

  end() {
    if (this.closed || (this.completed && this.playingSince === null)) return;
    this.completed = true;
    this.resumeAfterBuffer = false;
    this.stopAndSend();
  }

  error() {
    if (this.closed) return;
    this.errors = Math.min(1000, this.errors + 1);
    this.resumeAfterBuffer = false;
    this.stopAndSend();
  }

  close() {
    this.pause();
    this.closed = true;
  }

  private stopAndSend() {
    this.stopClock();
    this.send();
  }

  private stopClock() {
    if (this.playingSince !== null) {
      this.watchedMs += Math.max(0, Date.now() - this.playingSince);
      this.playingSince = null;
    }
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private send() {
    if (!this.started && !this.errors) return;
    this.unsent = false;
    const watchedMs = this.watchedMs + (this.playingSince === null ? 0 : Math.max(0, Date.now() - this.playingSince));
    const snapshot = {
      content_type: this.contentType, content_id: this.contentId,
      sequence: ++this.sequence, playing: this.playingSince !== null,
      platform: Platform.OS === "ios" ? "ios" : "android", started: this.started,
      watch_seconds: Math.min(86400, Math.floor(watchedMs / 1000)),
      max_position_seconds: this.position, duration_seconds: this.duration, completed: this.completed,
      error_count: this.errors, buffer_count: this.buffers,
    };
    void this.deliver(snapshot);
  }

  private async deliver(snapshot: { sequence: number }) {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt > 0 && snapshot.sequence !== this.sequence) return;
      try {
        this.session ??= publicApiClient.get<{ session_id: string }>("/playback-analytics/session")
          .then(({ data }) => data.session_id)
          .catch(error => {
            this.session = undefined;
            throw error;
          });
        const sessionId = await this.session;
        const auth = useAuthStore.getState();
        const token = this.authenticated && auth.user?.id === this.userId ? auth.token : null;
        await publicApiClient.post("/playback-analytics", { ...snapshot, session_id: sessionId }, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        return;
      } catch (error) {
        const status = (error as { response?: { status?: number } })?.response?.status;
        if (status && status < 500 && status !== 408 && status !== 429) return;
        if (attempt === 3 || snapshot.sequence !== this.sequence) return;
        await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** attempt));
      }
    }
  }
}