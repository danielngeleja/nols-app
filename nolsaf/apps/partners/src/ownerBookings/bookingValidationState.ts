import type { ApiError } from "@nolsaf/native-ui";
import type { BookingValidationEligibility, BookingValidationPreview } from "./types";
export type ValidationFailure = { message: string; status?: number; remainingAttempts: number | null; lockedUntil: number | null };
export function validationFailure(error: unknown, now = Date.now()): ValidationFailure {
  const e = error as ApiError;
  const payload = e?.payload as { error?: string; message?: string; remainingAttempts?: number; lockedUntil?: number; retryAfterSeconds?: number } | undefined;
  return { message: payload?.message || payload?.error || e?.message || "Could not check this booking.", status: e?.status,
    remainingAttempts: typeof payload?.remainingAttempts === "number" ? payload.remainingAttempts : null,
    lockedUntil: typeof payload?.lockedUntil === "number" ? payload.lockedUntil : typeof payload?.retryAfterSeconds === "number" ? now + payload.retryAfterSeconds * 1000 : null };
}
export function bookingVerdict(preview: BookingValidationPreview | null, eligibility: BookingValidationEligibility | null, failure: ValidationFailure | null) {
  const result = (kind: string, stamp: string, title: string, body: string, tone: "go" | "wait" | "stop" = "stop") => ({ kind, stamp, title, body, tone });
  if (preview) {
    const status = preview.booking.status.toUpperCase();
    if (["CHECKED_IN", "CHECKED_OUT"].includes(status)) return result("used", "USED", status === "CHECKED_IN" ? "Already checked in" : "Already checked out", "This arrival has already been recorded. The code cannot check in another guest.", "wait");
    if (["CANCELLED", "CANCELED"].includes(status)) return result("inactive", "CANCELLED", "Booking cancelled", "This booking cannot be checked in.");
    switch (eligibility?.status) {
      case "AFTER_CHECKOUT": return result("ended", "STAY ENDED", "This stay has ended", eligibility.reason || "The check-in window has passed.");
      case "BEFORE_CHECKIN": return result("early", "TOO EARLY", "The stay hasn’t started", eligibility.reason || "Check-in is not open yet.", "wait");
      case "INVALID_DATES": return result("dates", "REVIEW", "Dates need review", eligibility.reason || "Contact NoLSAF before confirming arrival.", "wait");
      case "CODE_NOT_ACTIVE": return result("inactive", /used|already.*validated/i.test(eligibility.reason) ? "USED" : "INACTIVE", /used|already.*validated/i.test(eligibility.reason) ? "This code was already used" : "Code is not active", eligibility.reason);
    }
    if (eligibility?.canValidate === true && eligibility.status === "IN_WINDOW") return result("valid", "VALID", "Ready to check in", "The code matches this booking. Review the guest and stay before confirming.", "go");
    return result("review", "REVIEW", "Eligibility needs review", eligibility?.reason || "Check-in eligibility was not confirmed by the server.", "wait");
  }
  if (!failure) return null;
  if (failure.status === 429) return result("locked", "PAUSED", "Code checks are paused", failure.message, "wait");
  if (failure.status === 0 || (failure.status != null && failure.status >= 500)) return result("offline", "UNAVAILABLE", "We couldn’t check this code", failure.message, "wait");
  if (/already.*(used|validated)|code.*used/i.test(failure.message)) return result("used", "USED", "This code was already used", failure.message, "wait");
  if (/ended|expired|after.*check.?out/i.test(failure.message)) return result("ended", "STAY ENDED", "This code is no longer valid", failure.message);
  return result("invalid", "NOT FOUND", "We couldn’t match this code", failure.message);
}
