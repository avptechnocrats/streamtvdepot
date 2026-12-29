import { apiClient } from "@/api/client";
import { UserProfile } from "@/types/models";

export interface UserProfileUpdate {
  full_name?: string;
  avatar_url?: string | null;
  country?: string | null;
  billing_line1?: string | null;
  billing_line2?: string | null;
  billing_city?: string | null;
  billing_state?: string | null;
  billing_postal_code?: string | null;
  billing_country?: string | null;
}

export async function getMyProfile(): Promise<UserProfile> {
  const { data } = await apiClient.get<UserProfile>("/auth/user/account");
  return data;
}

export async function updateMyProfile(payload: UserProfileUpdate): Promise<UserProfile> {
  const { data } = await apiClient.patch<UserProfile>("/auth/user/account", payload);
  return data;
}

export interface PhoneChallenge {
  challenge_id: string;
  current_required: boolean;
  message: string;
}

export async function sendPhoneVerification(password: string, phone: string): Promise<PhoneChallenge> {
  const { data } = await apiClient.post<PhoneChallenge>("/auth/user/account/phone-verification/send", { password, phone }, { timeout: 30000 });
  return data;
}

export async function resendPhoneVerification(challenge_id: string): Promise<PhoneChallenge> {
  const { data } = await apiClient.post<PhoneChallenge>("/auth/user/account/phone-verification/resend", { challenge_id }, { timeout: 30000 });
  return data;
}

export async function confirmPhoneVerification(challenge_id: string, otp: string): Promise<UserProfile | PhoneChallenge> {
  const { data } = await apiClient.post<UserProfile | PhoneChallenge>("/auth/user/account/phone-verification/confirm", { challenge_id, otp }, { timeout: 30000 });
  return data;
}

export async function removeMyAccount(currentPassword: string): Promise<void> {
  const response = await apiClient.delete("/auth/user/account", {
    data: { current_password: currentPassword, confirmation: "DELETE" },
  });
  if (response.status !== 204) throw new Error("Account removal was not confirmed.");
}

export async function changeMyPassword(currentPassword: string, newPassword: string): Promise<void> {
  await apiClient.post("/auth/user/change-password", {
    current_password: currentPassword,
    new_password: newPassword,
  });
}
