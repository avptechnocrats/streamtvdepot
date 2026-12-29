import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "@react-navigation/native";
import { isAxiosError } from "axios";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import MaterialCommunityIcons from "react-native-vector-icons/MaterialCommunityIcons";
import { AuthScreenShell } from "@/components/common/AuthScreenShell";
import { InputField } from "@/components/common/InputField";
import { PrimaryButton } from "@/components/common/PrimaryButton";
import { AuthStackParamList } from "@/navigation/types";
import { useAuth } from "@/hooks/useAuth";
import { fetchPhoneLoginEnabled, type LoginChallenge } from "@/services/authService";
import { clientConfig } from "@/config/clientConfig";
import { colors } from "@/theme/colors";
import { validateEmail, validatePassword } from "@/utils/authValidation";

type Props = NativeStackScreenProps<AuthStackParamList, "Login">;
type LoginMode = "email" | "phone";

const socialProviders = [
  { key: "google", label: "Google", icon: "google", iconColor: "#ea4335" },
  { key: "apple", label: "Apple", icon: "apple", iconColor: colors.textPrimary },
  { key: "facebook", label: "Facebook", icon: "facebook", iconColor: "#1877f2" },
] as const;

export function LoginScreen({ navigation }: Props) {
  const [mode, setMode] = useState<LoginMode>("email");
  const focused = useIsFocused();
  const settings = useQuery({
    queryKey: ["phone-login-enabled", clientConfig.slug],
    queryFn: ({ signal }) => fetchPhoneLoginEnabled(signal),
    enabled: focused,
    retry: false,
    networkMode: "always",
    gcTime: 0,
  });
  const phoneEnabled = settings.isSuccess && settings.data === true;
  if (!phoneEnabled && mode === "phone") setMode("email");

  return (
    <AuthScreenShell compact onHomePress={() => navigation.getParent()?.navigate("Main", { screen: "Home" } as never)}>
      {settings.isPending ? <ActivityIndicator accessibilityLabel="Loading sign in" color={colors.primaryStrong} /> : (
        <LoginForm key={mode} navigation={navigation} mode={mode} setMode={setMode} phoneEnabled={phoneEnabled} />
      )}
    </AuthScreenShell>
  );
}

function LoginForm({ navigation, mode, setMode, phoneEnabled }: {
  navigation: Props["navigation"];
  mode: LoginMode;
  setMode: (mode: LoginMode) => void;
  phoneEnabled: boolean;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loginOtp, setLoginOtp] = useState("");
  const [challenge, setChallenge] = useState<LoginChallenge | null>(null);
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});
  const { loginMutation, sendPhoneOtpMutation, verifyLoginMutation } = useAuth();
  const pending = loginMutation.isPending || sendPhoneOtpMutation.isPending || verifyLoginMutation.isPending;

  const updateIdentifier = (value: string) => {
    setIdentifier(value);
    setErrors((current) => ({ ...current, identifier: undefined }));
  };

  const updatePassword = (value: string) => {
    setPassword(value);
    setErrors((current) => ({ ...current, password: undefined }));
  };

  const phone = identifier.replace(/[\s()-]/g, "");
  const requestChallenge = () => mode === "phone"
    ? sendPhoneOtpMutation.mutateAsync(phone)
    : loginMutation.mutateAsync({ email: identifier.trim(), password });

  const onLogin = async () => {
    if (challenge) {
      const nextErrors = {
        identifier: !/^\d{6}$/.test(loginOtp) ? "Enter the 6-digit verification code." : undefined,
      };
      if (nextErrors.identifier) {
        setErrors(nextErrors);
        return;
      }
      try {
        await verifyLoginMutation.mutateAsync({ challengeId: challenge.challenge_id, otp: loginOtp });
      } catch (error) {
        const detail = isAxiosError<{ detail?: string }>(error) ? error.response?.data?.detail : undefined;
        Alert.alert("Verification failed", typeof detail === "string" ? detail : "Please try again later.");
      }
      return;
    }
    const nextErrors = {
      identifier: mode === "email" ? validateEmail(identifier) ?? undefined
        : /^\+[1-9]\d{6,14}$/.test(phone) ? undefined : "Enter a valid phone number with country code, starting with +.",
      password: mode === "email" ? validatePassword(password) ?? undefined : undefined,
    };

    if (nextErrors.identifier || nextErrors.password) {
      setErrors(nextErrors);
      return;
    }

    try {
      setChallenge(await requestChallenge());
    } catch (error) {
      const fallback = "Please verify your credentials and try again.";
      let message = fallback;

      if (isAxiosError<Record<string, unknown>>(error)) {
        const data = error.response?.data;
        const detail = typeof data?.detail === "string" ? data.detail : undefined;
        if (mode === "email" && error.response?.status === 403 && detail?.startsWith("Email not verified")) {
          navigation.replace("Signup", { verificationEmail: identifier.trim(), notice: detail });
          return;
        }
        const errorMessage = typeof data?.message === "string" ? data.message : undefined;
        const errorText = typeof data?.error === "string" ? data.error : undefined;
        message = detail || errorMessage || errorText || error.message || fallback;
      }

      Alert.alert("Sign in failed", message);
    }
  };

  const onResendCode = async () => {
    try {
      setChallenge(await requestChallenge());
      setLoginOtp("");
      setErrors({});
    } catch (error) {
      const detail = isAxiosError<{ detail?: string }>(error) ? error.response?.data?.detail : undefined;
      Alert.alert("Could not resend code", typeof detail === "string" ? detail : "Please try again later.");
    }
  };

  return (
      <View style={styles.content}>
        {phoneEnabled && <View style={styles.segmentedControl}>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: mode === "email" }} disabled={pending} onPress={() => setMode("email")} style={[styles.segment, mode === "email" && styles.segmentActive]}>
            <Text style={[styles.segmentText, mode === "email" && styles.segmentTextActive]}>Email</Text>
          </Pressable>
          <Pressable accessibilityRole="tab" accessibilityState={{ selected: mode === "phone" }} disabled={pending} onPress={() => setMode("phone")} style={[styles.segment, mode === "phone" && styles.segmentActive]}>
            <Text style={[styles.segmentText, mode === "phone" && styles.segmentTextActive]}>Phone</Text>
          </Pressable>
        </View>}

        {!challenge ? <InputField
          label={mode === "email" ? "Email address" : "Phone number"}
          hideLabel
          leadingIcon={mode === "email" ? "email" : "phone"}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={mode === "email" ? "email-address" : "phone-pad"}
          textContentType={mode === "email" ? "emailAddress" : "telephoneNumber"}
          value={identifier}
          editable={!pending}
          onChangeText={updateIdentifier}
          placeholder={mode === "email" ? "name@example.com" : "+91 98765 43210"}
          error={errors.identifier}
        /> : null}
        {!challenge && mode === "email" ? <InputField
          label="Password"
          hideLabel
          leadingIcon="password"
          secureTextEntry
          allowPasswordToggle
          autoCapitalize="none"
          textContentType="password"
          value={password}
          editable={!pending}
          onChangeText={updatePassword}
          placeholder="Enter your password"
          error={errors.password}
        /> : null}
        {challenge ? <InputField
          label="Verification code"
          hideLabel
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          value={loginOtp}
          editable={!pending}
          onChangeText={(value) => { setLoginOtp(value.replace(/\D/g, "").slice(0, 6)); setErrors((current) => ({ ...current, identifier: undefined })); }}
          placeholder="Verification code"
          maxLength={6}
          error={errors.identifier}
        /> : null}

        {challenge ? <Text style={styles.modeHint}>
          {mode === "phone" ? "If your phone number is registered and verified, you'll receive a sign-in code." : challenge.message}
        </Text> : null}

        <PrimaryButton label={pending ? "Please wait..." : challenge ? "Verify and sign in" : mode === "phone" ? "Send code" : "Sign In"} onPress={onLogin} disabled={pending} />

        {challenge ? <>
          <Pressable disabled={pending} onPress={onResendCode}><Text style={styles.link}>Resend code</Text></Pressable>
          <Pressable disabled={pending} onPress={() => { setChallenge(null); setLoginOtp(""); setErrors({}); }}><Text style={styles.link}>Back to sign in</Text></Pressable>
        </> : null}

        <View style={styles.socialSection}>
          <View style={styles.dividerRow}>
            <View style={styles.divider} />
            <Text style={styles.dividerText}>or continue with</Text>
            <View style={styles.divider} />
          </View>
          <View style={styles.socialGrid}>
            {socialProviders.map((provider) => (
              <Pressable
                key={provider.key}
                onPress={() => Alert.alert("Coming soon", `${provider.label} sign-in will be available in a future update.`)}
                style={styles.socialButton}
              >
                <MaterialCommunityIcons name={provider.icon} size={26} color={provider.iconColor} />
              </Pressable>
            ))}
          </View>
        </View>

        {!challenge && mode === "email" && <Pressable onPress={() => navigation.navigate("ForgotPassword")}>
          <Text style={styles.link}>Forgot password?</Text>
        </Pressable>}

        <Pressable disabled={pending} onPress={() => navigation.navigate("Signup")}>
          <Text style={styles.link}>New user? Create account</Text>
        </Pressable>
      </View>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 16,
  },
  segmentedControl: {
    flexDirection: "row",
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.05)",
    padding: 4,
    gap: 6,
  },
  segment: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentActive: {
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  segmentText: {
    color: colors.textSecondary,
    fontWeight: "700",
  },
  segmentTextActive: {
    color: colors.textPrimary,
  },
  modeHint: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
  },
  socialSection: {
    gap: 14,
  },
  dividerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  divider: {
    flex: 1,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  dividerText: {
    color: colors.textSecondary,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  socialGrid: {
    flexDirection: "row",
    gap: 10,
  },
  socialButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(255,255,255,0.04)",
    borderRadius: 18,
    paddingVertical: 14,
  },
  link: {
    color: colors.primaryStrong,
    fontWeight: "600",
    marginTop: 2,
    textAlign: "center",
  },
});
