import { Dispatch, ReactNode, SetStateAction, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Alert, FlatList, Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useQuery } from "@tanstack/react-query";
import MaterialCommunityIcons from "react-native-vector-icons/MaterialCommunityIcons";
import { useIsFocused, useNavigation, useScrollToTop } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { BrandLogo } from "@/components/common/BrandLogo";
import { Screen } from "@/components/common/Screen";
import { HeroBanner } from "@/components/content/HeroBanner";
import { ContentRail } from "@/components/content/ContentRail";
import { HeroBannerSkeleton } from "@/components/content/HeroBannerSkeleton";
import { ContentRailSkeleton } from "@/components/content/ContentRailSkeleton";
import { useHomeRows } from "@/hooks/useHomeRows";
import { useAppForeground } from "@/hooks/useAppActive";
import { usePlayerStore } from "@/store/playerStore";
import { RootStackParamList } from "@/navigation/types";
import { fetchContentDetails, fetchFeaturedMovieRail, fetchFeaturedVideos, fetchHomeMovieRail, listLiveTvChannels, LiveTvChannelOut } from "@/services/contentService";
import { fetchSeries } from "@/services/seriesService";
import { colors } from "@/theme/colors";
import { ContentItem } from "@/types/models";
import { dedupeContentItems, prefetchContentImages } from "@/utils/contentList";

export type HomeFilter = "movies" | "series" | "sports";

interface HomeScreenProps {
  activeFilter: HomeFilter | null;
  setActiveFilter: Dispatch<SetStateAction<HomeFilter | null>>;
}

const FILTERS: { key: HomeFilter | "home" | "live_tv"; label: string }[] = [
  { key: "home", label: "Home" },
  { key: "movies", label: "Movies" },
  { key: "series", label: "Series" },
  { key: "live_tv", label: "Watch TV" },
  { key: "sports", label: "Sports" },
];

function rowMatchesSports(rowName: string, contentType: string) {
  return contentType.toLowerCase().includes("sport") || rowName.toLowerCase().includes("sport");
}

function sanitizeImageUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === "null" || trimmed.toLowerCase() === "undefined") return undefined;
  return trimmed;
}

function getLiveChannelImage(channel: LiveTvChannelOut) {
  return sanitizeImageUrl(channel.thumbnails.square)
    || sanitizeImageUrl(channel.thumbnails.wide)
    || sanitizeImageUrl(channel.thumbnails.banner)
    || sanitizeImageUrl(channel.thumbnails.portrait);
}

const emptyItems: ContentItem[] = [];
const skipSubscription = () => () => undefined;

export function HomeScreen({ activeFilter, setActiveFilter }: HomeScreenProps) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const isFocused = useIsFocused();
  const foreground = useAppForeground();
  const active = isFocused && foreground;
  const openContent = useCallback((item: ContentItem) => navigation.navigate("ContentDetails", { contentId: item.id }), [navigation]);
  const openSeries = useCallback((item: ContentItem) => navigation.navigate("SeriesDetails", { seriesId: item.id }), [navigation]);
  const { width } = useWindowDimensions();
  const [activeSlide, setActiveSlide] = useState(0);
  const [heroVisible, setHeroVisible] = useState(true);
  const screenScrollRef = useRef<FlatList<ReactNode>>(null);
  const loadingMore = useRef(false);
  const [paginationVersion, setPaginationVersion] = useState(0);
  const heroListRef = useRef<FlatList<ContentItem> | null>(null);
  const lastPlayedContentId = usePlayerStore((state) => state.lastPlayedContentId);
  const lastPosition = useSyncExternalStore(
    active ? usePlayerStore.subscribe : skipSubscription,
    () => lastPlayedContentId ? usePlayerStore.getState().lastPositionSecondsByContentId[lastPlayedContentId] ?? 0 : 0,
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const showHomeContent = activeFilter === null;
  const showHomeRows = showHomeContent || activeFilter === "sports";
  const showMovieRails = showHomeContent || activeFilter === "movies";
  const canContinueWatching = showHomeContent && Boolean(lastPlayedContentId) && lastPosition > 0;
  useScrollToTop(screenScrollRef);
  const homePagination = useHomeRows({
    contentType: "video",
    enabled: showHomeRows,
  });
  const { data: homeRows, isLoading: homeLoading, refetch: refetchHomeRows } = homePagination;
  const moviePagination = useHomeRows({
    contentType: "movie",
    enabled: activeFilter === "movies",
  });
  const { data: movieRows, isLoading: moviesLoading, refetch: refetchMovieRows } = moviePagination;
  const seriesPagination = useHomeRows({
    contentType: "series",
    enabled: activeFilter === "series",
  });
  const { data: seriesCategoryRows, isLoading: seriesRowsLoading, refetch: refetchSeriesCategoryRows } = seriesPagination;
  const { data: seriesCatalog = emptyItems, isLoading: seriesCatalogLoading, refetch: refetchSeriesCatalog } = useQuery({
    queryKey: ["home-series-catalog"],
    queryFn: () => fetchSeries("latest"),
    enabled: activeFilter === "series",
    staleTime: 2 * 60 * 1000,
  });
  const { data: seriesSpotlight = emptyItems, refetch: refetchSeriesSpotlight } = useQuery({
    queryKey: ["home-series-spotlight"],
    queryFn: () => fetchSeries("latest", true),
    enabled: activeFilter === "series",
    staleTime: 2 * 60 * 1000,
  });
  const { data: continueWatchingItem, isLoading: continueWatchingLoading, refetch: refetchContinueWatching } = useQuery({
    queryKey: ["continue-watching-content", lastPlayedContentId],
    queryFn: () => fetchContentDetails(lastPlayedContentId as string),
    enabled: active && canContinueWatching,
    staleTime: 5 * 60 * 1000,
  });
  const { data: featuredVideos = emptyItems, isLoading: featuredLoading, refetch: refetchFeaturedVideos } = useQuery({
    queryKey: ["home-featured-videos"],
    queryFn: fetchFeaturedVideos,
    enabled: showHomeContent,
    staleTime: 5 * 60 * 1000,
  });
  const { data: liveChannels = [], isLoading: liveChannelsLoading, refetch: refetchLiveChannels } = useQuery({
    queryKey: ["home-live-tv-channels"],
    queryFn: () => listLiveTvChannels(),
    enabled: showHomeContent,
    staleTime: 5 * 60 * 1000,
  });
  const { data: topTenMovies = [], isLoading: topTenLoading, refetch: refetchTopTenMovies } = useQuery({
    queryKey: ["home-top-ten-movies"],
    queryFn: () => fetchHomeMovieRail("rating"),
    enabled: showMovieRails,
    staleTime: 60_000,
  });
  const { data: newReleases = [], isLoading: newReleasesLoading, refetch: refetchNewReleases } = useQuery({
    queryKey: ["home-new-releases"],
    queryFn: () => fetchHomeMovieRail("latest"),
    enabled: showMovieRails,
    staleTime: 60_000,
  });
  const { data: featuredMovies = [], isLoading: featuredMoviesLoading, refetch: refetchFeaturedMovies } = useQuery({
    queryKey: ["home-featured-movies"],
    queryFn: fetchFeaturedMovieRail,
    enabled: showMovieRails,
    staleTime: 60_000,
  });

  const visibleRows = useMemo(() => {
    if (activeFilter === "movies") return movieRows;
    if (activeFilter === "series") return seriesCategoryRows;
    if (activeFilter === "sports") return homeRows.filter((row) => rowMatchesSports(row.category_name, row.content_type));
    return homeRows;
  }, [activeFilter, homeRows, movieRows, seriesCategoryRows]);
  const rowPagination = activeFilter === "movies" ? moviePagination
    : activeFilter === "series" ? seriesPagination : homePagination;
  const loadMoreRows = useCallback(() => {
    if (!active || loadingMore.current || isRefreshing || rowPagination.isFetching || !rowPagination.hasNextPage) return;
    loadingMore.current = true;
    void rowPagination.fetchNextPage().catch(() => undefined).finally(() => {
      loadingMore.current = false;
      setPaginationVersion(version => version + 1);
    });
  }, [active, isRefreshing, rowPagination.isFetching, rowPagination.hasNextPage, rowPagination.fetchNextPage]);
  useEffect(() => {
    if (activeFilter === "sports" && !visibleRows.length && !rowPagination.isFetchNextPageError) loadMoreRows();
  }, [activeFilter, visibleRows.length, rowPagination.isFetchNextPageError, loadMoreRows, paginationVersion]);

  const rowsLoading = ((activeFilter === null || activeFilter === "sports") && homeLoading)
    || (activeFilter === "movies" && moviesLoading)
    || (activeFilter === "series" && seriesRowsLoading);
  const isLoading = showHomeContent
    ? featuredLoading || (featuredVideos.length === 0 && homeLoading)
    : rowsLoading || (activeFilter === "series" && seriesCatalogLoading);

  const topRatedSeries = useMemo(() => seriesCatalog
    .filter((item) => item.rating != null)
    .sort((first, second) => (second.rating ?? 0) - (first.rating ?? 0))
    .slice(0, 10), [seriesCatalog]);
  const recentSeries = useMemo(() => seriesCatalog.slice(0, 10), [seriesCatalog]);

  const featuredItems = useMemo<ContentItem[]>(() => {
    const items = activeFilter === "series"
      ? seriesSpotlight.length ? seriesSpotlight : seriesCatalog.some((item) => item.is_featured)
        ? seriesCatalog.filter((item) => item.is_featured) : seriesCatalog
      : activeFilter === null && featuredVideos.length
        ? featuredVideos
        : visibleRows.flatMap((row) => row.items);
    return dedupeContentItems(items).slice(0, 6);
  }, [activeFilter, featuredVideos, seriesCatalog, seriesSpotlight, visibleRows]);

  useEffect(() => {
    prefetchContentImages(featuredItems, 2);
  }, [featuredItems]);

  useEffect(() => {
    setActiveSlide(0);
    heroListRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [activeFilter, heroListRef]);

  const advanceHero = () => {
    if (featuredItems.length < 2) return;
    const nextIndex = (activeSlide + 1) % featuredItems.length;
    setActiveSlide(nextIndex);
    heroListRef.current?.scrollToIndex({ index: nextIndex, animated: true });
  };

  const handleRefresh = async () => {
    if (!active || isRefreshing) return;
    setIsRefreshing(true);
    try {
      const refreshes: Promise<unknown>[] = [];
      if (showHomeRows) refreshes.push(refetchHomeRows());
      if (activeFilter === "movies") refreshes.push(refetchMovieRows());
      if (activeFilter === "series") {
        refreshes.push(refetchSeriesCategoryRows(), refetchSeriesCatalog(), refetchSeriesSpotlight());
      }
      if (showHomeContent) refreshes.push(refetchFeaturedVideos(), refetchLiveChannels());
      if (canContinueWatching) refreshes.push(refetchContinueWatching());
      if (showMovieRails) refreshes.push(refetchTopTenMovies(), refetchNewReleases(), refetchFeaturedMovies());
      await Promise.allSettled(refreshes);
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <Screen
      virtualListRef={screenScrollRef}
      onVisibleKeysChange={keys => setHeroVisible(keys.includes("hero"))}
      onEndReached={() => {
        if (!rowPagination.isFetchNextPageError) loadMoreRows();
      }}
      listFooter={rowPagination.isFetchingNextPage ? <ContentRailSkeleton title="Categories" />
        : rowPagination.isFetchNextPageError ? (
          <Pressable onPress={loadMoreRows} accessibilityRole="button" style={styles.emptyWrap}>
            <Text style={styles.emptyText}>Couldn't load more categories. Retry</Text>
          </Pressable>
        ) : null}
      refreshing={isRefreshing}
      onRefresh={handleRefresh}
    >
      <View key="header" style={styles.headerRow}>
        <BrandLogo showTitle={false} size="small" />
        <Pressable style={styles.bellButton} onPress={() => Alert.alert("Notifications", "Notifications will be available soon.")} accessibilityRole="button" accessibilityLabel="Notifications">
          <MaterialCommunityIcons name="bell-outline" size={22} color={colors.textPrimary} />
        </Pressable>
      </View>

      <View key="filters" style={styles.filterRow}>
        {FILTERS.map((filter) => {
          const isSelected = filter.key === "home" ? activeFilter === null : activeFilter === filter.key;
          return (
            <Pressable
              key={filter.key}
              style={[styles.filterButton, isSelected && styles.filterButtonActive]}
              onPress={() => {
                if (filter.key === "home") {
                  setActiveFilter(null);
                  return;
                }
                if (filter.key === "live_tv") {
                  navigation.navigate("LiveTv");
                  return;
                }
                setActiveFilter(filter.key as HomeFilter);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
                style={[styles.filterLabel, isSelected && styles.filterLabelActive]}
              >
                {filter.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {isLoading ? (
        <View key="hero" style={styles.heroContainer}>
          <HeroBannerSkeleton />
        </View>
      ) : null}

      {!isLoading && featuredItems.length ? (
        <View key="hero" style={styles.heroContainer}>
          <FlatList
            ref={(ref) => {
              heroListRef.current = ref;
            }}
            style={styles.heroList}
            data={featuredItems}
            horizontal
            pagingEnabled
            decelerationRate="fast"
            keyExtractor={(item) => `featured-${item.id}`}
            initialNumToRender={1}
            maxToRenderPerBatch={1}
            windowSize={3}
            showsHorizontalScrollIndicator={false}
            getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
            onMomentumScrollEnd={(event) => {
              const offsetX = event.nativeEvent.contentOffset.x;
              const nextIndex = Math.round(offsetX / width);
              setActiveSlide(nextIndex);
            }}
            renderItem={({ item, index }) => (
              <View style={{ width }}>
                <HeroBanner
                  item={item}
                  isActive={isFocused && heroVisible && index === activeSlide}
                  onTrailerEnd={advanceHero}
                  onOpen={() => activeFilter === "series"
                    ? navigation.navigate("SeriesDetails", { seriesId: item.id })
                    : navigation.navigate("ContentDetails", { contentId: item.id })}
                  onPlay={() => activeFilter === "series"
                    ? navigation.navigate("SeriesDetails", { seriesId: item.id, autoplay: true })
                    : navigation.navigate("ContentDetails", { contentId: item.id, autoplay: true })}
                />
              </View>
            )}
          />

          <View style={styles.dotsWrap}>
            {featuredItems.map((item, index) => (
              <View key={`dot-${item.id}`} style={[styles.dot, index === activeSlide && styles.dotActive]} />
            ))}
          </View>
        </View>
      ) : null}

      {activeFilter === null && liveChannelsLoading ? <ContentRailSkeleton key="live-tv" title="Live TV Channels" variant="square" /> : null}
      {activeFilter === null && !liveChannelsLoading && liveChannels.some((channel) => channel.is_active !== false) ? (
        <View key="live-tv" style={styles.liveChannelsSection}>
          <View style={styles.liveChannelsHeader}>
            <View style={styles.liveChannelsHeading}>
              <MaterialCommunityIcons name="radio" size={18} color={colors.primary} />
              <Text style={styles.sectionTitle}>Live TV Channels</Text>
            </View>
            <Pressable onPress={() => navigation.navigate("LiveTv")} accessibilityRole="button">
              <Text style={styles.viewAllLabel}>View All</Text>
            </Pressable>
          </View>
          <FlatList
            horizontal
            data={liveChannels.filter(channel => channel.is_active !== false)}
            keyExtractor={channel => channel.id}
            initialNumToRender={3}
            maxToRenderPerBatch={2}
            windowSize={3}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.liveChannelsList}
            renderItem={({ item: channel }) => {
              const image = getLiveChannelImage(channel);
              return (
                <Pressable
                  key={channel.id}
                  style={styles.liveChannel}
                  onPress={() => navigation.navigate("LiveTvChannel", { channelId: channel.id })}
                  accessibilityRole="button"
                  accessibilityLabel={`Watch ${channel.title}`}
                >
                  {image ? (
                    <Image source={{ uri: image }} style={styles.liveChannelImage} resizeMode={channel.thumbnails.square ? "cover" : "contain"} />
                  ) : (
                    <Text style={styles.liveChannelFallback}>{channel.title.split(/\s+/).map((word) => word[0]).slice(0, 3).join("")}</Text>
                  )}
                  {channel.is_live ? <Text style={styles.liveBadge}>LIVE</Text> : null}
                </Pressable>
              );
            }}
          />
        </View>
      ) : null}

      {(activeFilter === null || activeFilter === "movies") && topTenLoading ? <ContentRailSkeleton key="top-movies" title="Top 10 Movies of the Month" /> : null}
      {(activeFilter === null || activeFilter === "movies") && !topTenLoading && topTenMovies.length > 0 ? (
        <ContentRail
          key="top-movies"
          title="Top 10 Movies of the Month"
          items={topTenMovies}
          ranked
          onOpen={openContent}
        />
      ) : null}
      {canContinueWatching && continueWatchingLoading ? <ContentRailSkeleton key="continue-watching" title="Continue Watching" variant="landscape" /> : null}
      {canContinueWatching && continueWatchingItem ? (
        <View key="continue-watching" style={styles.continueSection}>
          <Text style={styles.sectionTitle}>Continue Watching</Text>
          <Pressable
            style={styles.continueCard}
            onPress={() => navigation.navigate("ContentDetails", { contentId: continueWatchingItem.id })}
            accessibilityRole="button"
            accessibilityLabel={`Continue watching ${continueWatchingItem.title}`}
          >
            {sanitizeImageUrl(continueWatchingItem.thumbnails?.video_w_thumbnail) || sanitizeImageUrl(continueWatchingItem.thumbnails?.video_banner) ? (
              <Image
                source={{ uri: sanitizeImageUrl(continueWatchingItem.thumbnails?.video_w_thumbnail) || sanitizeImageUrl(continueWatchingItem.thumbnails?.video_banner) }}
                style={styles.continueImage}
                resizeMode="cover"
              />
            ) : <View style={styles.continueImage} />}
            <View style={styles.continueOverlay}>
              <MaterialCommunityIcons name="play-circle" size={32} color={colors.textPrimary} />
            </View>
            {continueWatchingItem.duration ? (
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${Math.min(100, (lastPosition / continueWatchingItem.duration) * 100)}%` }]} />
              </View>
            ) : null}
          </Pressable>
        </View>
      ) : null}
      {(activeFilter === null || activeFilter === "movies") && newReleasesLoading ? <ContentRailSkeleton key="new-releases" title="New Releases" /> : null}
      {(activeFilter === null || activeFilter === "movies") && !newReleasesLoading && newReleases.length > 0 ? (
        <ContentRail
          key="new-releases"
          title="New Releases"
          items={newReleases}
          onOpen={openContent}
        />
      ) : null}

      {(activeFilter === null || activeFilter === "movies") && featuredMoviesLoading ? <ContentRailSkeleton key="featured-movies" title="Featured Movies" variant="wider-landscape" /> : null}
      {(activeFilter === null || activeFilter === "movies") && !featuredMoviesLoading && featuredMovies.length > 0 ? (
        <ContentRail
          key="featured-movies"
          title="Featured Movies"
          items={featuredMovies}
          variant="wider-landscape"
          onOpen={openContent}
        />
      ) : null}

      {activeFilter === "series" && seriesCatalogLoading ? <ContentRailSkeleton key="top-series" title="Top Rated Series" /> : null}
      {activeFilter === "series" && !seriesCatalogLoading && topRatedSeries.length > 1 ? (
        <ContentRail key="top-series" title="Top Rated Series" items={topRatedSeries} ranked onOpen={openSeries} />
      ) : null}
      {activeFilter === "series" && seriesCatalogLoading ? <ContentRailSkeleton key="recent-series" title="Recently Added" variant="landscape" /> : null}
      {activeFilter === "series" && !seriesCatalogLoading && seriesCatalog.length > 0 ? (
        <ContentRail key="recent-series" title="Recently Added" items={recentSeries} variant="landscape" onOpen={openSeries} />
      ) : null}

      {rowsLoading ? <ContentRailSkeleton key="categories-loading" title="Categories" /> : null}
      {!rowsLoading && visibleRows.map((row) => (
        <ContentRail
          key={`category:${row.content_type}:${row.category_id}`}
          title={row.category_name}
          items={row.items}
          variant={activeFilter === "series" ? row.thumbnail_view === "portrait" ? "portrait" : row.thumbnail_view === "wider_landscape" ? "wider-landscape" : "landscape" : undefined}
          onOpen={activeFilter === "series" ? openSeries : openContent}
        />
      ))}

      {activeFilter === "series" && seriesCatalogLoading ? <ContentRailSkeleton key="all-series" title="All Series" /> : null}
      {activeFilter === "series" && !seriesCatalogLoading && seriesCatalog.length > 0 ? (
        <ContentRail key="all-series" title="All Series" items={seriesCatalog} onOpen={openSeries} />
      ) : null}

      {!isLoading && !rowPagination.isFetching && !rowPagination.hasNextPage && visibleRows.length === 0 && featuredItems.length === 0 ? (
        <View key="empty" style={styles.emptyWrap}>
          <Text style={styles.emptyTitle}>No content found</Text>
          <Text style={styles.emptyText}>Try another filter.</Text>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroContainer: {
    marginHorizontal: -16,
  },
  heroList: {
    marginTop: 14,
  },
  headerRow: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  bellButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filterRow: {
    marginTop: 14,
    flexDirection: "row",
    gap: 5,
  },
  filterButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  filterButtonActive: {
    borderColor: colors.primary,
    backgroundColor: `${colors.primary}22`,
  },
  filterLabel: {
    color: colors.textSecondary,
    fontWeight: "700",
    fontSize: 12,
  },
  filterLabelActive: {
    color: colors.textPrimary,
  },
  dotsWrap: {
    marginTop: 10,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255, 255, 255, 0.32)",
  },
  dotActive: {
    width: 18,
    borderRadius: 999,
    backgroundColor: "#ffffff",
  },
  emptyWrap: {
    marginTop: 26,
    paddingVertical: 20,
    alignItems: "center",
  },
  emptyTitle: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: "700",
  },
  emptyText: {
    marginTop: 6,
    color: colors.textSecondary,
    fontSize: 13,
  },
  liveChannelsSection: {
    marginTop: 22,
  },
  continueSection: {
    marginTop: 22,
  },
  continueCard: {
    position: "relative",
    width: 240,
    aspectRatio: 16 / 9,
    marginTop: 12,
    overflow: "hidden",
    borderRadius: 6,
    backgroundColor: colors.surface,
  },
  continueImage: {
    width: "100%",
    height: "100%",
  },
  continueOverlay: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    padding: 12,
    backgroundColor: "rgba(5, 6, 9, 0.48)",
  },
  progressTrack: {
    position: "absolute",
    right: 0,
    bottom: 0,
    left: 0,
    height: 3,
    backgroundColor: "rgba(255,255,255,0.35)",
  },
  progressFill: {
    height: "100%",
    backgroundColor: colors.primary,
  },
  liveChannelsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  liveChannelsHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 19,
    fontWeight: "800",
  },
  viewAllLabel: {
    color: colors.primaryStrong,
    fontSize: 13,
    fontWeight: "700",
  },
  liveChannelsList: {
    paddingRight: 16,
  },
  liveChannel: {
    width: 94,
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
    overflow: "hidden",
    backgroundColor: colors.surface,
    borderRadius: 6,
  },
  liveChannelImage: {
    width: "100%",
    height: "100%",
    backgroundColor: colors.surfaceMuted,
  },
  liveChannelFallback: {
    color: colors.textPrimary,
    fontSize: 20,
    fontWeight: "600",
  },
  liveBadge: {
    position: "absolute",
    top: 6,
    left: 6,
    overflow: "hidden",
    borderRadius: 2,
    backgroundColor: colors.primary,
    color: colors.textPrimary,
    paddingHorizontal: 5,
    paddingVertical: 2,
    fontSize: 9,
    fontWeight: "900",
  },
});
