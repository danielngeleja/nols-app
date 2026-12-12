import { apiRequest } from "@nolsaf/native-ui";

export function sendRecoveryCode(email: string) {
  return apiRequest<{ ok?: boolean }>("/api/auth/send-otp", { method: "POST", body: { email: email.trim().toLowerCase(), role: "RESET", resetApp: "PARTNERS" } });
}
export async function verifyRecoveryCode(email: string, otp: string) {
  const result = await apiRequest<{ resetToken?: string; user?: { id: number } }>("/api/auth/verify-otp", { method: "POST", body: { email: email.trim().toLowerCase(), otp, role: "RESET", resetApp: "PARTNERS" } });
  if (!result.resetToken || !result.user?.id) throw new Error("Could not verify the code. Request a new code and try again.");
  return { token: result.resetToken, userId: result.user.id };
}
export async function finishPasswordRecovery(userId: number, token: string, password: string) {
  const result = await apiRequest<{ ok?: boolean }>("/api/auth/reset-password", { method: "POST", body: { userId, token, password } });
  if (!result.ok) throw new Error("Could not update your password. Please try again.");
}
