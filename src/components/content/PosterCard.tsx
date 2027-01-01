import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import MaterialCommunityIcons from "react-native-vector-icons/MaterialCommunityIcons";
import { ContentItem } from "@/types/models";
import { SkeletonBlock } from "@/components/common/SkeletonBlock";
import { TrailerPreview } from "@/components/content/TrailerPreview";
import { usePosterRadius } from "@/hooks/usePosterRadius";
import { colors } from "@/theme/colors";

type CardVariant = "portrait" | "landscape" | "wider-landscape";

interface PosterCardProps {
  item: ContentItem;
  onPress: () => void;
  rank?: number;
  variant?: CardVariant;
  previewOnFocus?: boolean;
  previewActive?: boolean;
  showTitle?: boolean;
}

function sanitizeImageUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const lowered = trimmed.toLowerCase();
  if (lowered === "null" || lowered === "undefined") return undefined;
  return trimmed;
}

export function PosterCard({ item, onPress, rank, variant = "portrait", previewOnFocus = false, previewActive = true, showTitle = true }: PosterCardProps) {
  const [focused, setFocused] = useState(false);
  const posterRadius = usePosterRadius();
  const image = (variant === "portrait"
    ? sanitizeImageUrl(item.thumbnails?.video_h_thumbnail) || sanitizeImageUrl(item.thumbnails?.video_w_thumbnail)
    : sanitizeImageUrl(item.thumbnails?.video_w_thumbnail) || sanitizeImageUrl(item.thumbnails?.video_h_thumbnail))
    || sanitizeImageUrl(item.thumbnails?.video_banner)
    || undefined;
  const isPortraitBannerFallback = variant === "portrait"
    && !sanitizeImageUrl(item.thumbnails?.video_h_thumbnail)
    && Boolean(image);
  const trailer = sanitizeImageUrl(item.trailer_hls_url) || sanitizeImageUrl(item.trailer_display_url);
  const [imageLoaded, setImageLoaded] = useState(!image);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageLoaded(!image);
    setImageFailed(false);
  }, [image]);

  useEffect(() => {
    if (!previewActive) setFocused(false);
  }, [previewActive]);

  return (
    <Pressable
      onPress={onPress}
      onFocus={previewOnFocus ? () => setFocused(true) : undefined}
      onBlur={previewOnFocus ? () => setFocused(false) : undefined}
      style={[styles.card, variant === "landscape" && styles.cardLandscape, variant === "wider-landscape" && styles.cardWideLandscape, { borderRadius: posterRadius }]}
      accessibilityRole="button"
      accessibilityLabel={item.title}
    >
      <View style={[styles.imageFrame, variant === "landscape" && styles.imageFrameLandscape, variant === "wider-landscape" && styles.imageFrameWideLandscape]}>
        {image && !imageFailed && isPortraitBannerFallback ? (
          <Image source={{ uri: image }} style={styles.fallbackBackdrop} resizeMode="cover" resizeMethod="resize" />
        ) : null}
        {image && !imageFailed ? (
          <Image
            source={{ uri: image }}
            style={[styles.poster, isPortraitBannerFallback && styles.transparentPoster, variant === "landscape" && styles.posterLandscape, variant === "wider-landscape" && styles.posterWideLandscape]}
            resizeMode={isPortraitBannerFallback ? "contain" : "cover"}
            resizeMethod="resize"
            fadeDuration={120}
            onLoadEnd={() => setImageLoaded(true)}
            onError={() => {
              setImageFailed(true);
              setImageLoaded(true);
            }}
          />
        ) : (
          <View style={[styles.poster, styles.posterFallback, variant === "landscape" && styles.posterLandscape, variant === "wider-landscape" && styles.posterWideLandscape]}>
            <MaterialCommunityIcons name="image-off-outline" size={28} color={colors.textSecondary} />
          </View>
        )}
        {!imageLoaded ? <SkeletonBlock style={styles.posterSkeleton} /> : null}
        {previewOnFocus && previewActive && focused && trailer ? (
          <TrailerPreview source={trailer} active controlPosition="bottom-right" />
        ) : null}
        {rank ? <Text style={styles.rank}>{rank}</Text> : null}
      </View>
      {showTitle ? (
        <View style={styles.meta}>
          <Text numberOfLines={1} style={styles.title}>
            {item.title}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 154,
    overflow: "hidden",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 8,
  },
  cardLandscape: {
    width: 220,
  },
  cardWideLandscape: {
    width: 270,
  },
  imageFrame: {
    position: "relative",
  },
  poster: {
    width: "100%",
    height: 190,
    backgroundColor: colors.surfaceMuted,
  },
  posterFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  fallbackBackdrop: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.25,
  },
  transparentPoster: {
    backgroundColor: "transparent",
  },
  posterLandscape: {
    height: 124,
  },
  posterWideLandscape: {
    height: 152,
  },
  imageFrameLandscape: {
    aspectRatio: 16 / 9,
  },
  imageFrameWideLandscape: {
    aspectRatio: 16 / 9,
  },
  posterSkeleton: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  rank: {
    position: "absolute",
    bottom: 4,
    left: 6,
    color: colors.textPrimary,
    fontSize: 34,
    fontWeight: "900",
    lineHeight: 38,
    textShadowColor: "rgba(0, 0, 0, 0.9)",
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 4,
  },
  meta: {
    padding: 10,
  },
  title: {
    color: colors.textPrimary,
    fontWeight: "700",
  },
});
