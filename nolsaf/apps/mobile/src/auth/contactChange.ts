import { formatCooldown, getCooldownUntil } from "../lib/otpCooldown";
import { getErrorMessage, type ApiError } from "../lib/apiClient";

/** What to do after the server refused a code. `over` means that change is gone and must be started again; `wrong` that the digits were. */
export function codeProblem(error: unknown): { text: string; over: boolean; wrong?: boolean } {
  const { status, payload } = (error ?? {}) as Partial<ApiError>, { code, attemptsRemaining: left } = (payload ?? {}) as { code?: string; attemptsRemaining?: number };
  if (code === "CONTACT_CHANGE_CODE_INVALID") return { over: false, wrong: true, text: typeof left === "number" && left > 0 ? `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.` : "That code is not right." };
  if (code === "CONTACT_CHANGE_LOCKED") return { over: true, text: "Too many wrong codes. Start again." };
  if (code === "CONTACT_CHANGE_EXPIRED") return { over: true, text: "That code is too old. Start again." };
  return { text: getErrorMessage(error, "Could not check the code. Please try again."), over: status === 409 || status === 502 };
}

/** Why no code was sent, with the wait when the server asked for one. */
export function sendProblem(error: unknown): string {
  const until = (error as ApiError | undefined)?.status === 429 ? getCooldownUntil(error) : null;
  return until && until > Date.now() ? `Too many codes. Try again in ${formatCooldown(until - Date.now())}.` : getErrorMessage(error, "Could not send the code. Please try again.");
}
