import { useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import MaterialCommunityIcons from "react-native-vector-icons/MaterialCommunityIcons";
import { isAxiosError } from "axios";
import { BackTitleHeader } from "@/components/common/BackTitleHeader";
import { InputField } from "@/components/common/InputField";
import { PrimaryButton } from "@/components/common/PrimaryButton";
import { Screen } from "@/components/common/Screen";
import { RootStackParamList } from "@/navigation/types";
import { confirmPhoneVerification, resendPhoneVerification, sendPhoneVerification, updateMyProfile, type PhoneChallenge } from "@/services/accountService";
import { useAuthStore } from "@/store/authStore";
import { colors } from "@/theme/colors";
import { normalizePhone, validateFullName } from "@/utils/authValidation";

type Props = NativeStackScreenProps<RootStackParamList, "AccountDetails">;

export function AccountDetailsScreen({ navigation }: Props) {
  const user = useAuthStore(state => state.user);
  const [name, setName] = useState(user?.full_name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [step, setStep] = useState<"profile" | "password" | "code">("profile");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [challenge, setChallenge] = useState<PhoneChallenge | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const nameChanged = name.trim() !== (user?.full_name ?? "").trim();
  const phoneChanged = normalizePhone(phone) !== normalizePhone(user?.phone ?? "");
  const nameError = nameChanged ? validateFullName(name) : null;
  const phoneError = (phoneChanged || phone) && (!/^[+0-9 ()-]+$/.test(phone) || !/^\+[1-9]\d{6,14}$/.test(normalizePhone(phone)))
    ? "Include the country code, for example +12025550123." : null;
  const verifying = step !== "profile";

  function cancelVerification() {
    setChallenge(null);
    setCooldown(0);
    setPassword("");
    setCode("");
    setStep("profile");
  }

  async function submit(resend = false) {
    if (!user || busy || (verifying ? phoneError : nameError || !nameChanged)) return;
    setBusy(true);
    try {
      const updated = !verifying ? await updateMyProfile({ full_name: name.trim() })
        : !challenge ? await sendPhoneVerification(password, normalizePhone(phone))
        : resend ? await resendPhoneVerification(challenge.challenge_id)
        : await confirmPhoneVerification(challenge.challenge_id, code);
      if (useAuthStore.getState().user?.id !== user.id) return;
      if ("challenge_id" in updated) {
        setChallenge(updated);
        setCooldown(60);
        setCode("");
        setPassword("");
        setStep("code");
        return;
      }
      if (!updated.id) throw new Error("Phone verification unavailable");
      useAuthStore.getState().updateUser(updated);
      if (verifying) setPhone(updated.phone ?? "");
      else setName(updated.full_name ?? "");
      setSaved(step === "profile");
      cancelVerification();
    } catch (error) {
      const detail = isAxiosError(error) ? error.response?.data?.detail : undefined;
      Alert.alert(verifying ? "Phone verification" : "Couldn't save changes", typeof detail === "string" ? detail : "Please try again later.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <BackTitleHeader title="Account details" onBack={() => navigation.goBack()} />
        <View style={styles.form}>
          <View style={styles.identity}>
            <MaterialCommunityIcons name="email-outline" size={22} color={colors.primaryStrong} />
            <View style={styles.screen}>
              <Text style={styles.label}>Sign-in email</Text>
              <Text selectable style={styles.email}>{user?.email}</Text>
            </View>
            <MaterialCommunityIcons name="lock-outline" size={18} color={colors.textSecondary} />
          </View>
          <InputField label="Full name" leadingIcon="user" value={name} autoCapitalize="words" autoComplete="name"
            editable={!busy && !verifying} error={nameError ?? undefined} onChangeText={value => { setName(value); setSaved(false); }} />
          <InputField label="Phone number" leadingIcon="phone" value={phone} keyboardType="phone-pad" placeholder="+12025550123"
            editable={!busy && !verifying} error={phoneError ?? undefined} onChangeText={value => { setPhone(value); setSaved(false); }} />
          {user?.phone && !phoneChanged && !verifying ? (
            <View style={styles.status}>
              <MaterialCommunityIcons name={user.is_phone_verified ? "check-circle-outline" : "alert-circle-outline"} size={18} color={user.is_phone_verified ? colors.success : colors.textSecondary} />
              <Text style={styles.label}>{user.is_phone_verified ? "Phone verified" : "Not verified"}</Text>
            </View>
          ) : null}
          {user?.country && !verifying ? <Text style={styles.label}>Country: {user.country}</Text> : null}
          {verifying ? <>
            <Text style={styles.label}>{challenge?.message ?? (user?.is_phone_verified ? "Verify your current number first, then the new number. Your current number stays active until both checks pass." : "Confirm your password to receive a code on this number.")}</Text>
            {step === "password" ? (
              <InputField key="password" label="Current password" secureTextEntry allowPasswordToggle autoCapitalize="none" autoCorrect={false} value={password} onChangeText={setPassword} editable={!busy} />
            ) : (
              <InputField key={challenge?.challenge_id} label={challenge?.current_required ? "Current number code" : "Phone verification code"} keyboardType="number-pad" textContentType="oneTimeCode" value={code} onChangeText={value => setCode(value.replace(/\D/g, "").slice(0, 6))} editable={!busy} />
            )}
            <PrimaryButton label={busy ? "Please wait..." : step === "password" ? "Send code" : challenge?.current_required ? "Verify and send next code" : "Confirm code"} onPress={() => submit()} disabled={busy || (step === "password" ? !password : code.length !== 6)} />
            {challenge && <Pressable accessibilityRole="button" disabled={busy || cooldown > 0} onPress={() => submit(true)}><Text style={styles.link}>{cooldown ? `Resend in ${cooldown}s` : "Resend code"}</Text></Pressable>}
            {user?.is_phone_verified && (!challenge || challenge.current_required) && <Pressable accessibilityRole="button" disabled={busy} onPress={() => { cancelVerification(); navigation.navigate("Help"); }}><Text style={styles.link}>Lost access to your current number?</Text></Pressable>}
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => { cancelVerification(); setPhone(user?.phone ?? ""); }}><Text style={styles.cancel}>Cancel</Text></Pressable>
          </> : <>
            {(phoneChanged || (user?.phone && !user.is_phone_verified)) && <PrimaryButton label={phoneChanged ? "Verify new number" : "Verify phone"} disabled={busy || Boolean(phoneError)} onPress={() => { setStep("password"); setSaved(false); }} />}
            {(nameChanged || saved) && <PrimaryButton label={busy ? "Saving..." : saved && !nameChanged ? "Name saved" : "Save name"} onPress={() => submit()} disabled={busy || !nameChanged || Boolean(nameError)} />}
          </>}
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  form: { marginTop: 22, gap: 18 },
  identity: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 20, borderBottomWidth: 1, borderBottomColor: colors.border },
  email: { color: colors.textPrimary, fontWeight: "600", fontSize: 16, marginTop: 4 },
  label: { fontSize: 14, color: colors.textSecondary },
  status: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: -6 },
  link: { color: colors.primaryStrong, fontWeight: "700", marginLeft: 8 },
  cancel: { textAlign: "center", color: colors.textSecondary, padding: 10 },
});