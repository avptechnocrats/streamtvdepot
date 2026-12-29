import { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { isAxiosError } from "axios";
import Icon from "react-native-vector-icons/MaterialCommunityIcons";
import { BackTitleHeader } from "@/components/common/BackTitleHeader";
import { InputField } from "@/components/common/InputField";
import { Screen } from "@/components/common/Screen";
import { RootStackParamList } from "@/navigation/types";
import { removeMyAccount } from "@/services/accountService";
import { useAuthStore } from "@/store/authStore";
import { usePlayerStore } from "@/store/playerStore";
import { colors } from "@/theme/colors";

type Props = NativeStackScreenProps<RootStackParamList, "RemoveAccount">;

export function RemoveAccountScreen({ navigation }: Props) {
  const user = useAuthStore(state => state.user);
  const queryClient = useQueryClient();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const disabled = busy || !password || !user;

  async function remove() {
    if (disabled || useAuthStore.getState().user?.id !== user?.id) return;
    setBusy(true);
    setError("");
    try {
      await removeMyAccount(password);
    } catch (reason) {
      const detail = isAxiosError(reason) ? reason.response?.data?.detail : null;
      setError(typeof detail === "string" ? detail : "We couldn't confirm account removal. Check your connection and try again.");
      setBusy(false);
      setPassword("");
      return;
    }
    if (useAuthStore.getState().user?.id !== user?.id) return;
    setPassword("");
    useAuthStore.getState().clearSession();
    queryClient.clear();
    const cleared = await usePlayerStore.getState().clearHistory().then(() => true, () => false);
    Alert.alert("Account removed", cleared ? "Your account has been removed and you've been signed out." : "Your account was removed, but some playback history may remain on this device.");
  }

  function confirmRemoval() {
    if (disabled) return;
    Alert.alert("Permanently remove account?", `This deletes the streaming account for ${user.email}. You will lose access to all purchases. This cannot be undone.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove account", style: "destructive", onPress: remove },
    ]);
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <BackTitleHeader title="Remove account" onBack={() => { if (!busy) navigation.goBack(); }} />
        <View style={styles.body}>
          <Icon name="account-remove-outline" size={42} color={colors.danger} />
          <Text style={styles.title}>This action is permanent</Text>
          <Text style={styles.email}>{user?.email}</Text>
          <Text style={styles.copy}>Your profile, watchlist, viewing history and support tickets will be deleted. You'll lose access to subscriptions, rentals and PPV purchases immediately.</Text>
          <Text style={styles.copy}>We stop renewals managed by this service. Cancel any subscription billed by another provider directly with them. Removing your account does not issue a refund.</Text>
          <Text style={styles.copy}>We retain billing and transaction records. For accounts with financial history, we may also retain encrypted identity and billing details for tax, legal and dispute resolution purposes until the retention period and any legal holds end.</Text>
          <InputField label="Current password" value={password} secureTextEntry allowPasswordToggle autoCapitalize="none" autoCorrect={false}
            editable={!busy} onChangeText={value => { setPassword(value); setError(""); }} />
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }} onPress={confirmRemoval}
            style={({ pressed }) => [styles.remove, (pressed || disabled) && styles.dim]}>
            <Text style={styles.removeText}>{busy ? "Removing account..." : "Remove account"}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => navigation.goBack()} style={styles.cancel}>
            <Text style={styles.email}>Keep account</Text>
          </Pressable>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { paddingTop: 24, gap: 16 },
  title: { fontSize: 22, fontWeight: "800", color: colors.textPrimary },
  email: { fontSize: 16, fontWeight: "600", color: colors.textPrimary },
  copy: { fontSize: 15, lineHeight: 22, color: colors.textSecondary },
  error: { color: colors.danger, fontSize: 14 },
  remove: { minHeight: 50, alignItems: "center", justifyContent: "center", borderRadius: 6, backgroundColor: colors.danger },
  removeText: { fontWeight: "800", fontSize: 16, color: colors.background },
  dim: { opacity: 0.5 },
  cancel: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});