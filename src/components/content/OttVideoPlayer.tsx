/**
 * OttVideoPlayer
 *
 * Production-grade video player using react-native-video v6 (TheWidlarzGroup).
 *
 * ─── Streaming formats ────────────────────────────────────────────────────────
 *  HLS   (.m3u8)    iOS AVPlayer + Android ExoPlayer
 *  DASH  (.mpd)     Android ExoPlayer
 *  SmoothStreaming  Android ExoPlayer
 *  MP4              Both platforms
 *
 * ─── DRM ─────────────────────────────────────────────────────────────────────
 *  Widevine L1/L3           Android (MediaDrm via ExoPlayer)
 *  FairPlay Streaming       iOS (AVPlayer + certificate + license server)
 *  PlayReady                Android (selected devices via ExoPlayer)
 *
 * ─── Analytics ───────────────────────────────────────────────────────────────
 *  Events: PLAY_ATTEMPT → PLAY_START → QUARTILE_25/50/75/100 → PLAY_END
 *          BUFFER_START / BUFFER_END, SEEK_END, QUALITY_CHANGE, ERROR
 *  QoS:    startupLatencyMs, rebufferCount, totalRebufferMs, avgBitrateKbps
 *  Wire your backend once: registerAnalyticsDispatch(fn) at app startup.
 *
 * ─── Resume playback ─────────────────────────────────────────────────────────
 *  Position is saved on the device; the backend has no progress endpoint yet.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View } from "react-native";
import { DRMType } from "react-native-video";
import type {
  OnBandwidthUpdateData,
  OnBufferData,
  OnLoadData,
  OnPlaybackStateChangedData,
  OnProgressData,
  OnSeekData,
  OnVideoErrorData,
  VideoRef,
} from "react-native-video";
import { PlaybackView, PlayerFrame } from "./PlaybackView";
import { createPlaybackSession, PlaybackAnalytics } from "@/services/analyticsService";
import { PlaybackMetrics, type AnalyticsContentType } from "@/services/playbackMetrics";
import { fetchDrmConfig, PlaybackSource } from "@/services/playbackService";
import { usePlayerStore } from "@/store/playerStore";
import { colors } from "@/theme/colors";

// ─── Props ────────────────────────────────────────────────────────────────────

interface OttVideoPlayerProps {
  title: string;
  contentId: string;
  analyticsType?: AnalyticsContentType | null;
  source: PlaybackSource;
  /** Resume offset in seconds. */
  startPositionSeconds?: number;
  onPlaybackEnd?: () => void;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PROGRESS_SAVE_INTERVAL_MS = 10_000;
const RESUME_THRESHOLD_SECONDS = 5;

// ─── Component ────────────────────────────────────────────────────────────────

export function OttVideoPlayer({ title, contentId, source, startPositionSeconds = 0, onPlaybackEnd, analyticsType = "video" }: OttVideoPlayerProps) {
  const videoRef = useRef<VideoRef | null>(null);
  const analyticsRef = useRef<PlaybackAnalytics | null>(null);
  const metricsRef = useRef<PlaybackMetrics | null>(null);
  const hasSoughtRef = useRef(false);
  const lastSavedAt = useRef(0);
  const lastSavedSec = useRef(0);
  const lastPosSec = useRef(0);

  const [drmReady, setDrmReady] = useState(!source.drmEnabled);
  const [drmError, setDrmError] = useState(false);
  const [drmToken, setDrmToken] = useState<string | null>(null);
  const [drmLicenseUrl, setDrmLicenseUrl] = useState<string | undefined>(undefined);
  const [drmFairplayCertUrl, setDrmFairplayCertUrl] = useState<string | undefined>(undefined);
  const [isBuffering, setIsBuffering] = useState(true);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [playerKey, setPlayerKey] = useState(0);

  const setLastPositionSeconds = usePlayerStore((s) => s.setLastPositionSeconds);

  function saveProgress() {
    const seconds = Math.floor(lastPosSec.current);
    if (!analyticsType || seconds <= 0 || seconds === lastSavedSec.current) return;
    lastSavedSec.current = seconds;
    lastSavedAt.current = Date.now();
    setLastPositionSeconds(contentId, seconds);
  }

  useEffect(() => {
    if (!analyticsType) return;
    const metrics = new PlaybackMetrics(contentId, analyticsType);
    metricsRef.current = metrics;
    return () => {
      metrics.close();
      if (metricsRef.current === metrics) metricsRef.current = null;
    };
  }, [contentId, analyticsType]);

  // ── Analytics session ──────────────────────────────────────────────────────
  useEffect(() => {
    lastPosSec.current = 0;
    lastSavedSec.current = 0;
    hasSoughtRef.current = false;
    analyticsRef.current = createPlaybackSession(contentId);
    return () => {
      analyticsRef.current?.endSession();
      saveProgress();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentId]);

  // ── DRM token resolution ───────────────────────────────────────────────────
  useEffect(() => {
    if (!source.drmEnabled) {
      setDrmReady(true);
      return;
    }

    fetchDrmConfig(contentId)
      .then((cfg) => {
        if (!cfg?.licenseToken) {
          setDrmError(true);
        } else {
          setDrmToken(cfg.licenseToken);
          setDrmLicenseUrl(cfg.licenseServerUrl);
          setDrmFairplayCertUrl(cfg.fairplayCertificateUrl);
        }
        setDrmReady(true);
      })
      .catch(() => {
        setDrmError(true);
        setDrmReady(true);
      });
  }, [contentId, source.drmEnabled]);

  // ── Event handlers ─────────────────────────────────────────────────────────

  function onLoad(data: OnLoadData): void {
    analyticsRef.current?.onLoad(data.duration * 1000);
    setIsBuffering(false);
    const resumeSeconds = startPositionSeconds;
    const resumeIsNearEnd = data.duration > 0 && resumeSeconds >= data.duration - 10;
    // Seek to resume position once after load (ExoPlayer/AVPlayer need a short defer)
    if (!hasSoughtRef.current && resumeSeconds > RESUME_THRESHOLD_SECONDS && !resumeIsNearEnd) {
      hasSoughtRef.current = true;
      setTimeout(() => {
        videoRef.current?.seek(resumeSeconds);
      }, 80);
    }
  }

  function onProgress(data: OnProgressData): void {
    const posMs = data.currentTime * 1000;
    const durMs = data.seekableDuration * 1000;

    lastPosSec.current = data.currentTime;
    if (Date.now() - lastSavedAt.current >= PROGRESS_SAVE_INTERVAL_MS) saveProgress();

    analyticsRef.current?.onProgress(posMs, durMs);
  }

  function onBuffer(data: OnBufferData): void {
    setIsBuffering(data.isBuffering);
    analyticsRef.current?.onBuffer(data.isBuffering);
  }

  function onBandwidthUpdate(data: OnBandwidthUpdateData): void {
    analyticsRef.current?.onBitrateChange(data.bitrate);
  }

  function onSeek(data: OnSeekData): void {
    analyticsRef.current?.onSeek(data.currentTime, data.seekTime);
  }

  function onEnd(): void {
    metricsRef.current?.end();
    analyticsRef.current?.onEnd();
    onPlaybackEnd?.();
  }

  function onError(err: OnVideoErrorData): void {
    metricsRef.current?.error();
    const code = String(err.error.errorCode ?? (err.error as { domain?: string }).domain ?? "UNKNOWN");
    const msg = (err.error as { localizedDescription?: string }).localizedDescription
      ?? err.error.errorString
      ?? "Playback error";
    analyticsRef.current?.onError(code, msg);
    setPlaybackError("We could not play this stream. Check your connection and try again.");
  }

  function onPlaybackStateChanged(data: OnPlaybackStateChangedData): void {
    if (!data.isPlaying) saveProgress();
    analyticsRef.current?.onPlayStateChange(data.isPlaying);
  }

  // ── DRM config object for react-native-video ───────────────────────────────
  const drmConfig = useMemo(() =>
    source.drmEnabled && drmToken
      ? {
          type: Platform.OS === "ios" ? DRMType.FAIRPLAY : DRMType.WIDEVINE,
          licenseServer: drmLicenseUrl,
          headers: {
            Authorization: `Bearer ${drmToken}`,
            "Content-Type": "application/octet-stream",
          },
          ...(Platform.OS === "ios" && drmFairplayCertUrl
            ? { certificateUrl: drmFairplayCertUrl }
            : {}),
        }
      : undefined,
  [source.drmEnabled, drmToken, drmLicenseUrl, drmFairplayCertUrl]);

  const videoSource = useMemo(() => ({
    uri: source.uri,
    ...(drmConfig ? { drm: drmConfig } : {}),
  }), [source.uri, drmConfig]);

  // ── Render ────────────────────────────────────────────────────────────────

  if (!drmReady) {
    return (
      <View style={styles.stateWrap}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.stateMeta}>Preparing secure stream...</Text>
      </View>
    );
  }

  if (drmError) {
    return (
      <View style={styles.drmErrorWrap}>
        <Text style={styles.drmErrorTitle}>Playback unavailable</Text>
        <Text style={styles.drmErrorBody}>
          A DRM license could not be retrieved for this content. Please verify your subscription status and try again.
        </Text>
      </View>
    );
  }

  if (playbackError) {
    return (
      <View style={styles.drmErrorWrap}>
        <Text style={styles.drmErrorTitle}>Playback interrupted</Text>
        <Text style={styles.drmErrorBody}>{playbackError}</Text>
        <Text
          style={styles.retryText}
          onPress={() => {
            setPlaybackError(null);
            setIsBuffering(true);
            setPlayerKey((value) => value + 1);
          }}
        >
          Try again
        </Text>
      </View>
    );
  }

  return (
    <PlayerFrame style={styles.container}>
      <PlaybackView
        key={`${contentId}:${playerKey}`}
        title={title}
        live={analyticsType === "ppv_event"}
        buffering={isBuffering}
        playerRef={videoRef}
        metricsRef={metricsRef}
        source={videoSource}
        onLoad={onLoad}
        onProgress={onProgress}
        onBuffer={onBuffer}
        onBandwidthUpdate={onBandwidthUpdate}
        onSeek={onSeek}
        onEnd={onEnd}
        onError={onError}
        onPlaybackStateChanged={onPlaybackStateChanged}
      />
    </PlayerFrame>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    marginTop: 16,
    borderRadius: 6,
    overflow: "hidden",
    backgroundColor: "#000",
  },
  stateWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 30,
    gap: 8,
  },
  stateMeta: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  drmErrorWrap: {
    marginTop: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 6,
  },
  drmErrorTitle: {
    color: colors.danger,
    fontWeight: "700",
    fontSize: 16,
  },
  drmErrorBody: {
    color: colors.textSecondary,
    lineHeight: 19,
  },
  retryText: {
    color: colors.primaryStrong,
    fontWeight: "800",
    marginTop: 4,
  },
});
