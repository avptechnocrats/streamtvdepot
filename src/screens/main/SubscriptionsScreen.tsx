import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { BackTitleHeader } from "@/components/common/BackTitleHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { Screen } from "@/components/common/Screen";
import { fetchMySubscriptions } from "@/services/historyService";
import { RootStackParamList } from "@/navigation/types";
import { useAuthStore } from "@/store/authStore";
import { colors } from "@/theme/colors";

export function SubscriptionsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const userId = useAuthStore((state) => state.user?.id);
  const { data = [], isLoading, isError, refetch } = useQuery({ queryKey: ["subscriptions-history", userId], queryFn: () => fetchMySubscriptions("subscription"), enabled: Boolean(userId) });

  return (
    <Screen scroll={false} contentStyle={styles.container}>
      <BackTitleHeader
        title="Subscriptions"
        onBack={() => {
          if (navigation.canGoBack()) {
            navigation.goBack();
            return;
          }
          navigation.navigate("Main", { screen: "Account" } as never);
        }}
      />
      <FlatList
        data={data}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.plan}>{item.plan_name}</Text>
            <Text style={styles.meta}>Status: {item.status}</Text>
            <Text style={styles.meta}>Start: {item.started_at}</Text>
            <Text style={styles.meta}>Expiry: {item.expires_at || "N/A"}</Text>
          </View>
        )}
        ListEmptyComponent={isLoading ? (
          <ActivityIndicator style={styles.container} color={colors.primary} />
        ) : isError ? (
          <EmptyState icon="alert-circle-outline" title="Couldn't load subscriptions" actionLabel="Try again" actionIcon="refresh" onAction={() => { void refetch(); }} />
        ) : (
          <EmptyState
            icon="credit-card-outline"
            title="No subscriptions yet"
            message="Choose a plan to start watching. Your subscription history will appear here."
            actionLabel="View plans"
            actionIcon="card-account-details-outline"
            onAction={() => navigation.navigate("Pricing")}
          />
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { flexGrow: 1, gap: 10, paddingTop: 14, paddingBottom: 28 },
  card: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    padding: 12,
    gap: 4,
  },
  plan: { color: colors.textPrimary, fontWeight: "800", fontSize: 16 },
  meta: { color: colors.textSecondary, fontSize: 12 },
});
