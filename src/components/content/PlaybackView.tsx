import { ComponentProps, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, BackHandler, Pressable, StatusBar, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import LinearGradient from "react-native-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Icon from "react-native-vector-icons/MaterialCommunityIcons";
import Video, { VideoRef } from "react-native-video";
import { ScreenExpandedContext, ScreenFullscreenContext } from "@/components/common/Screen";
import { useFullscreenOrientation } from "@/hooks/useFullscreenOrientation";
import { useAppActive } from "@/hooks/useAppActive";
import type { PlaybackMetrics } from "@/services/playbackMetrics";
import { qualityLimits, usePlayerStore } from "@/store/playerStore";

export function PlayerFrame({ style, ...props }: ComponentProps<typeof View>) {
  const expanded = useContext(ScreenExpandedContext);
  return <View {...props} accessibilityViewIsModal={expanded} style={expanded ? styles.expanded : style} />;
}

function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = String(Math.floor(whole / 60) % 60).padStart(2, "0");
  return `${hours ? `${hours}:` : ""}${minutes}:${String(whole % 60).padStart(2, "0")}`;
}

type Props = ComponentProps<typeof Video> & {
  title: string;
  live?: boolean;
  buffering: boolean;
  playerRef?: React.MutableRefObject<VideoRef | null>;
  metricsRef?: React.RefObject<PlaybackMetrics>;
};

export function PlaybackView({ title, live, buffering, playerRef, metricsRef, onLoad, onProgress, onEnd, onBuffer, onPlaybackStateChanged, ...video }: Props) {
  const localRef = useRef<VideoRef | null>(null);
  const player = playerRef ?? localRef;
  const setExpanded = useContext(ScreenFullscreenContext);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const active = useAppActive();
  const [requested, setRequested] = useState(false);
  const expanded = requested && focused && width > height;
  useFullscreenOrientation(requested && focused);
  const [paused, setPaused] = useState(false);
  const [external, setExternal] = useState(false);
  // AirPlay keeps playing while the phone is locked.
  const suspended = paused || !focused || (!active && !external);
  const [ended, setEnded] = useState(false);
  const [muted, setMuted] = useState(false);
  const settings = usePlayerStore(state => state.settings);
  const [fitOverride, setFit] = useState<boolean | null>(null);
  const fit = fitOverride ?? !settings.fillScreen;
  const [visible, setVisible] = useState(true);
  const [duration, setDuration] = useState(0);
  const latestPosition = useRef(0);
  const [position, setPosition] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  const trackWidth = useRef(0);
  const opacity = useRef(new Animated.Value(1)).current;
  const [interaction, setInteraction] = useState(0);

  useLayoutEffect(() => {
    if (suspended) metricsRef?.current?.pause();
  }, [metricsRef, suspended]);

  useLayoutEffect(() => {
    if (!expanded) return;
    setExpanded(true);
    return () => setExpanded(false);
  }, [expanded, setExpanded]);

  function toggleFullscreen() {
    setRequested(value => !value);
    setFit(null);
  }

  useEffect(() => {
    if (!requested) return;
    if (!focused) {
      toggleFullscreen();
      return;
    }
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      toggleFullscreen();
      return true;
    });
    return () => back.remove();
  }, [requested, focused]);

  useEffect(() => {
    if (visible) setPosition(latestPosition.current);
    Animated.timing(opacity, { toValue: visible ? 1 : 0, duration: 160, useNativeDriver: true }).start();
  }, [opacity, visible]);

  useEffect(() => {
    if (!visible || suspended || buffering || preview !== null) return;
    const timer = setTimeout(() => setVisible(false), 3500);
    return () => clearTimeout(timer);
  }, [visible, suspended, buffering, preview, interaction, expanded]);

  function seek(seconds: number) {
    const target = Math.min(duration, Math.max(0, seconds));
    player.current?.seek(target);
    latestPosition.current = target;
    setPosition(target);
    setEnded(false);
    setPreview(null);
  }

  function button(name: string, label: string, action: () => void, size = 26) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => {
        setInteraction(value => value + 1);
        action();
      }} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
        <Icon name={name} size={size} color="#fff" />
      </Pressable>
    );
  }

  const seekable = !live && duration > 0;
  const time = preview ?? position;
  const fraction = seekable ? Math.max(0, Math.min(1, time / duration)) : 0;
  const timeAt = (offset: number) => duration * Math.max(0, Math.min(1, offset / Math.max(1, trackWidth.current)));
  const paddingHorizontal = expanded ? Math.max(24, insets.left, insets.right) : 6;

  return (
    <View style={expanded ? styles.expanded : styles.inline}>
      {expanded && <StatusBar hidden />}
      <Video {...video} ref={player} style={StyleSheet.absoluteFill} controls={false} paused={suspended}
        progressUpdateInterval={1000}
        onExternalPlaybackChange={data => setExternal(data.isExternalPlaybackActive)}
        maxBitRate={qualityLimits[settings.quality]} rate={live ? 1 : settings.speed}
        muted={muted} resizeMode={expanded && !fit ? "cover" : "contain"}
        onPlaybackStateChanged={data => {
          if (data.isPlaying && suspended) return;
          if (data.isPlaying) metricsRef?.current?.play();
          else metricsRef?.current?.pause();
          onPlaybackStateChanged?.(data);
        }}
        onBuffer={data => {
          if (!suspended) metricsRef?.current?.setBuffering(data.isBuffering);
          onBuffer?.(data);
        }}
        onLoad={data => {
          setDuration(Number.isFinite(data.duration) ? data.duration : 0);
          onLoad?.(data);
        }}
        onProgress={data => {
          if (!suspended) metricsRef?.current?.progress(data.currentTime, data.seekableDuration);
          if (!live) {
            latestPosition.current = data.currentTime;
            if (visible) setPosition(data.currentTime);
          }
          onProgress?.(data);
        }}
        onEnd={() => {
          setEnded(true);
          setPaused(true);
          setVisible(true);
          onEnd?.();
        }} />
      <Pressable style={StyleSheet.absoluteFill} accessibilityLabel={visible ? "Hide controls" : "Show controls"}
        onPress={() => setVisible(value => !value)} />
      <Animated.View pointerEvents={visible ? "box-none" : "none"} accessibilityElementsHidden={!visible}
        importantForAccessibility={visible ? "auto" : "no-hide-descendants"} style={[StyleSheet.absoluteFill, { opacity }]}>
        <LinearGradient pointerEvents="none" colors={["#000b", "#0003", "#0003", "#000c"]} style={StyleSheet.absoluteFill} />
        <View pointerEvents="box-none" style={[styles.row, styles.top, { paddingHorizontal, top: expanded ? 12 : 0 }]}>
          {expanded && button("chevron-down", "Exit fullscreen", toggleFullscreen, 32)}
          <Text style={styles.title} numberOfLines={1}>{expanded ? title : ""}</Text>
          {expanded && button(fit ? "aspect-ratio" : "fit-to-screen-outline", fit ? "Fill screen" : "Fit video", () => setFit(!fit))}
          {button(muted ? "volume-off" : "volume-high", muted ? "Unmute" : "Mute", () => setMuted(!muted))}
        </View>
        <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.row, styles.center, { gap: expanded ? 64 : 24 }]}>
          {seekable && button("rewind-10", "Back 10 seconds", () => seek(position - 10), expanded ? 42 : 30)}
          {buffering ? <View style={styles.button} /> : button(ended ? "replay" : paused ? "play" : "pause", ended ? "Replay" : paused ? "Play" : "Pause", () => {
            if (ended) seek(0);
            setPaused(!paused);
          }, expanded ? 68 : 46)}
          {seekable && button("fast-forward-10", "Forward 10 seconds", () => seek(position + 10), expanded ? 42 : 30)}
        </View>
        <View pointerEvents="box-none" style={[styles.row, styles.bottom, { paddingHorizontal, bottom: expanded ? Math.max(10, insets.bottom) : 0 }]}>
          {seekable ? <>
            <Text style={styles.time}>{clock(time)}</Text>
            <View style={styles.scrubber} accessibilityRole="adjustable" accessibilityLabel="Playback position"
              accessibilityValue={{ min: 0, max: Math.ceil(duration), now: Math.floor(time) }}
              accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
              onAccessibilityAction={({ nativeEvent }) => seek(position + (nativeEvent.actionName === "increment" ? 10 : -10))}
              onLayout={({ nativeEvent }) => { trackWidth.current = nativeEvent.layout.width; }}
              onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
              onResponderGrant={event => setPreview(timeAt(event.nativeEvent.locationX))}
              onResponderMove={event => setPreview(timeAt(event.nativeEvent.locationX))}
              onResponderRelease={event => seek(timeAt(event.nativeEvent.locationX))}
              onResponderTerminate={() => setPreview(null)}>
              <View pointerEvents="none" style={styles.track}>
                <View style={[styles.progress, { width: `${fraction * 100}%` }]} />
                <View style={[styles.thumb, { left: `${fraction * 100}%` }]} />
              </View>
            </View>
            <Text style={styles.time}>{clock(duration)}</Text>
          </> : <View style={styles.live}>{live && <><View style={styles.dot} /><Text style={styles.time}>LIVE</Text></>}</View>}
          {button(expanded ? "fullscreen-exit" : "fullscreen", requested ? "Exit fullscreen" : "Fullscreen", toggleFullscreen, 30)}
        </View>
      </Animated.View>
      {buffering && <ActivityIndicator pointerEvents="none" style={StyleSheet.absoluteFill} color="#fff" size="large" />}
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { width: "100%", aspectRatio: 16 / 9, backgroundColor: "#000" },
  expanded: { ...StyleSheet.absoluteFillObject, zIndex: 100, backgroundColor: "#000" },
  row: { flexDirection: "row", alignItems: "center" },
  top: { position: "absolute", left: 0, right: 0 },
  bottom: { position: "absolute", left: 0, right: 0 },
  center: { justifyContent: "center" },
  button: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.55 },
  title: { flex: 1, fontSize: 18, fontWeight: "700", color: "#fff", paddingHorizontal: 10 },
  time: { fontSize: 12, fontVariant: ["tabular-nums"], color: "#fff", marginLeft: 6 },
  live: { flex: 1, flexDirection: "row", alignItems: "center", paddingLeft: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#ff3045" },
  scrubber: { flex: 1, height: 44, justifyContent: "center", marginHorizontal: 12 },
  track: { height: 4, borderRadius: 2, backgroundColor: "#ffffff66" },
  progress: { height: 4, borderRadius: 2, backgroundColor: "#ff3045" },
  thumb: { position: "absolute", top: -5, marginLeft: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: "#ff3045" },
});