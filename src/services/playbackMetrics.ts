import { Platform } from "react-native";
import { publicApiClient } from "@/api/client";
import { useAuthStore } from "@/store/authStore";

export type AnalyticsContentType = "video" | "episode" | "live_stream" | "ppv_event";

export class PlaybackMetrics {
  private readonly session = publicApiClient.get<{ session_id: string }>("/playback-analytics/session").then(({ data }) => data.session_id);
  private readonly authenticated = Boolean(useAuthStore.getState().token);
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
    this.session.catch(() => undefined);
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
    this.send();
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
      platform: Platform.OS === "ios" ? "ios" : "android", started: this.started,
      watch_seconds: Math.min(86400, Math.floor(watchedMs / 1000)),
      max_position_seconds: this.position, duration_seconds: this.duration, completed: this.completed,
      error_count: this.errors, buffer_count: this.buffers,
    };
    void this.session.then((sessionId) => {
      const token = this.authenticated ? useAuthStore.getState().token : null;
      return publicApiClient.post("/playback-analytics", { ...snapshot, session_id: sessionId }, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
    }).catch(() => undefined);
  }
}