import { Children, createContext, isValidElement, PropsWithChildren, ReactNode, RefObject, useCallback, useRef, useState } from "react";
import { FlatList, NativeScrollEvent, NativeSyntheticEvent, RefreshControl, ScrollView, StyleProp, StyleSheet, View, ViewStyle, ViewToken } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import LinearGradient from "react-native-linear-gradient";
import { colors } from "@/theme/colors";

type ScreenScrollListener = (scrollY: number) => void;
type SubscribeToScreenScroll = (listener: ScreenScrollListener) => () => void;

export const ScreenScrollContext = createContext<SubscribeToScreenScroll>(() => () => undefined);
export const ScreenFullscreenContext = createContext<(active: boolean) => void>(() => undefined);
export const ScreenExpandedContext = createContext(false);

interface ScreenProps extends PropsWithChildren {
  scroll?: boolean;
  scrollRef?: RefObject<ScrollView>;
  virtualListRef?: RefObject<FlatList<ReactNode>>;
  onVisibleKeysChange?: (keys: string[]) => void;
  onEndReached?: () => void;
  listFooter?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  onScrollYChange?: (scrollY: number) => void;
  onScrollingChange?: (isScrolling: boolean) => void;
  refreshing?: boolean;
  onRefresh?: () => void;
}

export function Screen({ children, scroll = true, scrollRef, virtualListRef, onVisibleKeysChange, onEndReached, listFooter, contentStyle, onScrollYChange, onScrollingChange, refreshing, onRefresh }: ScreenProps) {
  const scrollListeners = useRef(new Set<ScreenScrollListener>());
  const [fullscreen, setFullscreen] = useState(false);
  const localScrollRef = useRef<ScrollView>(null);
  const scrollPosition = useRef(0);
  const changeFullscreen = useCallback((active: boolean) => {
    setFullscreen(active);
    (scrollRef ?? localScrollRef).current?.scrollTo({ y: active ? 0 : scrollPosition.current, animated: false });
  }, [scrollRef]);
  const visibilityCallback = useRef(onVisibleKeysChange);
  visibilityCallback.current = onVisibleKeysChange;
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 70 });
  const handleViewability = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    visibilityCallback.current?.(viewableItems.map(item => item.key));
  });
  const subscribeToScroll = useCallback<SubscribeToScreenScroll>((listener) => {
    scrollListeners.current.add(listener);
    return () => scrollListeners.current.delete(listener);
  }, []);
  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const scrollY = event.nativeEvent.contentOffset.y;
    if (!fullscreen) scrollPosition.current = scrollY;
    scrollListeners.current.forEach((listener) => listener(scrollY));
    onScrollYChange?.(scrollY);
  }, [onScrollYChange, fullscreen]);

  const sections: ReactNode[] = [];
  if (virtualListRef) Children.forEach(children, child => {
    if (isValidElement(child)) sections.push(child);
  });
  const content = virtualListRef ? (
    <FlatList
      ref={virtualListRef}
      data={sections}
      keyExtractor={(item, index) => isValidElement(item) && item.key != null ? String(item.key) : String(index)}
      renderItem={({ item }) => <>{item}</>}
      contentContainerStyle={[styles.content, contentStyle]}
      onScroll={handleScroll}
      scrollEventThrottle={32}
      initialNumToRender={3}
      maxToRenderPerBatch={2}
      windowSize={3}
      removeClippedSubviews={false}
      viewabilityConfig={viewabilityConfig.current}
      onViewableItemsChanged={handleViewability.current}
      onEndReached={onEndReached}
      onEndReachedThreshold={1}
      ListFooterComponent={listFooter ? <>{listFooter}</> : null}
      refreshControl={onRefresh ? (
        <RefreshControl
          refreshing={Boolean(refreshing)}
          onRefresh={onRefresh}
          tintColor={colors.primary}
          colors={[colors.primary]}
          progressBackgroundColor={colors.backgroundElevated}
        />
      ) : undefined}
    />
  ) : scroll ? (
    <ScrollView
      ref={scrollRef ?? localScrollRef}
      scrollEnabled={!fullscreen}
      contentContainerStyle={fullscreen ? styles.fullscreen : [styles.content, contentStyle]}
      onScroll={handleScroll}
      onScrollBeginDrag={() => onScrollingChange?.(true)}
      onScrollEndDrag={(event) => {
        if (Math.abs(event.nativeEvent.velocity?.y ?? 0) < 0.1) onScrollingChange?.(false);
      }}
      onMomentumScrollBegin={() => onScrollingChange?.(true)}
      onMomentumScrollEnd={() => onScrollingChange?.(false)}
      scrollEventThrottle={32}
      refreshControl={onRefresh ? (
        <RefreshControl
          refreshing={Boolean(refreshing)}
          onRefresh={onRefresh}
          tintColor={colors.primary}
          colors={[colors.primary]}
          progressBackgroundColor={colors.backgroundElevated}
        />
      ) : undefined}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.content, contentStyle]}>{children}</View>
  );


  return (
    <ScreenScrollContext.Provider value={subscribeToScroll}>
      <LinearGradient colors={[colors.background, colors.backgroundElevated, colors.background]} style={styles.gradient}>
        <SafeAreaView edges={fullscreen ? [] : ["top"]} style={styles.safe}>
          <ScreenFullscreenContext.Provider value={changeFullscreen}>
            <ScreenExpandedContext.Provider value={fullscreen}>{content}</ScreenExpandedContext.Provider>
          </ScreenFullscreenContext.Provider>
        </SafeAreaView>
      </LinearGradient>
    </ScreenScrollContext.Provider>
  );
}

const styles = StyleSheet.create({
  gradient: { flex: 1 },
  safe: { flex: 1 },
  fullscreen: { height: "100%", overflow: "hidden", backgroundColor: "#000" },
  content: { paddingHorizontal: 16, paddingBottom: 24 },
});
