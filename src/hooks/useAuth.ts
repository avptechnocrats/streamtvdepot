import { useMutation } from "@tanstack/react-query";
import { fetchMe, login, LoginPayload, sendPhoneOtp, signup, verifyEmail, verifyLoginChallenge } from "@/services/authService";
import { useAuthStore } from "@/store/authStore";

export function useAuth() {
  const setSession = useAuthStore((s) => s.setSession);
  const setTokenOnly = useAuthStore((s) => s.setTokenOnly);

  const loginMutation = useMutation({
    mutationFn: (payload: LoginPayload) => login(payload),
  });

  const signupMutation = useMutation({
    mutationFn: ({ fullName, email, password, phone }: { fullName: string; email: string; password: string; phone?: string }) =>
      signup(fullName, email, password, phone),
  });

  const sendPhoneOtpMutation = useMutation({ mutationFn: sendPhoneOtp });
  const verifyLoginMutation = useMutation({
    mutationFn: ({ challengeId, otp }: { challengeId: string; otp: string }) => verifyLoginChallenge(challengeId, otp),
    onSuccess: async (payload) => {
      await setTokenOnly(payload.access_token, payload.refresh_token ?? null);
      const user = payload.user ?? (await fetchMe());
      await setSession(payload.access_token, user, payload.refresh_token ?? null);
    },
  });

  const verifyEmailMutation = useMutation({
    mutationFn: ({ email, otp }: { email: string; otp: string }) => verifyEmail(email, otp),
  });

  return {
    loginMutation,
    sendPhoneOtpMutation,
    verifyLoginMutation,
    signupMutation,
    verifyEmailMutation,
  };
}
