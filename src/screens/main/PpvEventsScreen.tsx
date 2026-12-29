import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FlatList, Image, Pressable, StyleSheet, Text, View } from "react-native";
import MaterialCommunityIcons from "react-native-vector-icons/MaterialCommunityIcons";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { BackTitleHeader } from "@/components/common/BackTitleHeader";
import { Screen } from "@/components/common/Screen";
import { usePosterRadius } from "@/hooks/usePosterRadius";
import { RootStackParamList } from "@/navigation/types";
import { fetchPpvEvents, PpvEvent } from "@/services/ppvService";
import { colors } from "@/theme/colors";

type Props = NativeStackScreenProps<RootStackParamList, "PpvEvents">;

function PpvCard({ event, posterRadius, featured, onPress }: { event: PpvEvent; posterRadius: number; featured: boolean; onPress: () => void }) {
  const [failed, setFailed] = useState<string[]>([]);
  const { portrait, wide, banner } = event.thumbnails ?? {};
  const image = (featured ? [wide, banner, portrait] : [portrait, wide, banner])
    .map(uri => uri?.trim())
    .find(uri => uri && !failed.includes(uri));

  return (
    <Pressable style={featured ? styles.featured : styles.card} onPress={onPress} accessibilityRole="button">
      <View style={[styles.posterWrap, { borderRadius: posterRadius, aspectRatio: featured ? 16 / 9 : 2 / 3 }]}>
        <View style={styles.posterFallback}>
          <MaterialCommunityIcons name={event.is_live ? "broadcast" : "ticket-outline"} size={48} color={colors.primaryStrong} />
        </View>
        {image ? <Image key={image} source={{ uri: image }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setFailed(previous => [...previous, image])} /> : null}
        <View style={[styles.badge, event.is_live ? styles.liveBadge : styles.ppvBadge]}>
          <MaterialCommunityIcons name={event.is_live ? "radio" : "ticket-outline"} size={12} color={event.is_live ? "#fff" : "#17120a"} />
          <Text style={[styles.badgeText, !event.is_live && styles.ppvBadgeText]}>{event.is_live ? "LIVE" : "PPV"}</Text>
        </View>
      </View>
      <Text numberOfLines={2} style={styles.title}>{event.title}</Text>
      <Text numberOfLines={1} style={styles.category}>{event.category || "Pay-per-view event"}</Text>
    </Pressable>
  );
}

export function PpvEventsScreen({ navigation }: Props) {
  const posterRadius = usePosterRadius();
  const { data: events = [], isLoading } = useQuery({
    queryKey: ["ppv-events"],
    queryFn: fetchPpvEvents,
    staleTime: 60_000,
  });

  return (
    <Screen scroll={false} contentStyle={styles.container}>
      <BackTitleHeader title="PPV Events" subtitle="Exclusive live events with one-time access" onBack={() => navigation.goBack()} />
      {isLoading ? <Text style={styles.status}>Loading events...</Text> : null}
      {!isLoading && !events.length ? (
        <View style={styles.empty}>
          <MaterialCommunityIcons name="ticket-outline" size={38} color={colors.textSecondary} />
          <Text style={styles.emptyTitle}>No PPV events available</Text>
          <Text style={styles.emptyText}>Check back soon for the next exclusive live event.</Text>
        </View>
      ) : (
        <FlatList
          data={events}
          numColumns={2}
          keyExtractor={(event) => event.id}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => <PpvCard event={item} featured={events.length === 1} posterRadius={posterRadius} onPress={() => navigation.navigate("PpvEventDetails", { eventId: item.id })} />}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { paddingTop: 16, paddingBottom: 24 },
  row: { justifyContent: "space-between", marginBottom: 18 },
  card: { width: "48%" },
  featured: { width: "100%" },
  posterWrap: { overflow: "hidden", backgroundColor: colors.surfaceMuted },
  posterFallback: { flex: 1, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: 8, left: 8, borderRadius: 5, paddingHorizontal: 7, paddingVertical: 4, flexDirection: "row", alignItems: "center", gap: 4 },
  liveBadge: { backgroundColor: "#dc2626" },
  ppvBadge: { backgroundColor: "#f59e0b" },
  badgeText: { color: "#fff", fontSize: 10, fontWeight: "800" },
  ppvBadgeText: { color: "#17120a" },
  title: { marginTop: 8, color: colors.textPrimary, fontSize: 14, fontWeight: "700" },
  category: { marginTop: 3, color: colors.textSecondary, fontSize: 12 },
  status: { marginTop: 20, color: colors.textSecondary, textAlign: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, gap: 8 },
  emptyTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: "800" },
  emptyText: { color: colors.textSecondary, textAlign: "center" },
});
