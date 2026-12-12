import { expect, it } from "vitest";
import { bookingVerdict, validationFailure } from "./bookingValidationState";
import type { BookingValidationPreview } from "./types";
const preview = { booking: { status: "CONFIRMED" } } as BookingValidationPreview;
it("requires explicit API eligibility before allowing a valid arrival", () => {
  expect(bookingVerdict(preview, { canValidate: true, status: "IN_WINDOW" }, null)?.kind).toBe("valid");
  expect(bookingVerdict(preview, null, null)?.kind).toBe("review");
});
it("presents used codes without allowing a second check-in", () => {
  expect(bookingVerdict({ ...preview, booking: { ...preview.booking, status: "CHECKED_IN" } }, { canValidate: true, status: "IN_WINDOW" }, null)?.kind).toBe("used");
  expect(bookingVerdict(preview, { canValidate: false, status: "CODE_NOT_ACTIVE", reason: "This code was already used" }, null)?.stamp).toBe("USED");
});
it.each([ ["BEFORE_CHECKIN", "early"], ["AFTER_CHECKOUT", "ended"], ["INVALID_DATES", "dates"] ])("uses the API's %s window status", (status, kind) => {
  expect(bookingVerdict(preview, { canValidate: false, status, reason: "Server window reason" }, null)).toMatchObject({ kind, body: "Server window reason" });
});
it("preserves real attempts and the server lockout deadline", () => {
  const failure = validationFailure({ status: 429, payload: { error: "Paused", remainingAttempts: 0, lockedUntil: 9999 } }, 1000);
  expect(failure).toMatchObject({ lockedUntil: 9999, remainingAttempts: 0 });
  expect(bookingVerdict(null, null, failure)?.kind).toBe("locked");
});
it("distinguishes unavailable service from an invalid code", () => {
  expect(bookingVerdict(null, null, validationFailure({ status: 0, message: "Offline" }))?.kind).toBe("offline");
  expect(bookingVerdict(null, null, validationFailure({ status: 400, payload: { error: "Invalid booking code", remainingAttempts: 2 } }))?.kind).toBe("invalid");
});
