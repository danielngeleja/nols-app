import { describe, expect, it } from "vitest";
import { customerWarnings, isImpossiblePhone, isThrowawayEmail } from "./customerWarnings.js";

const joined = new Date("2026-12-22T14:04:00Z");
const codes = (input: Partial<Parameters<typeof customerWarnings>[0]>) => customerWarnings({ createdAt: joined, ...input }).map((w) => w.code);

describe("customer warnings", () => {
  it("flags the account that probed the card callback", () => {
    expect(codes({ email: "coralprobe.1@mailinator.com", phone: "+12021556312", attemptsAt: [new Date("2026-12-22T14:06:00Z")] }))
      .toEqual(["THROWAWAY_EMAIL", "IMPOSSIBLE_PHONE", "NOTHING_CONFIRMED", "QUICK_ATTEMPT"]);
  });

  it("stays quiet for an honest guest who confirmed nothing and booked straight away", () => {
    expect(codes({ email: "asha@example.com", phone: "+255712345678", attemptsAt: [joined] })).toEqual([]);
  });

  it("does not count bookings made before the account existed", () => {
    expect(codes({ email: "a@mailinator.com", attemptsAt: [new Date("2026-12-01T00:00:00Z")] })).not.toContain("QUICK_ATTEMPT");
  });

  it.each(["+255712345678", "+12025550123", "+447700900123", "+254712345678", "0712345678", "", null])("accepts %s", (phone) => {
    expect(isImpossiblePhone(phone)).toBe(false);
  });
  it.each(["+12021556312", "+1202555", "+25571234", "+0712345678"])("rejects %s", (phone) => {
    expect(isImpossiblePhone(phone)).toBe(true);
  });

  it("matches the whole domain, not a lookalike", () => {
    expect(isThrowawayEmail("x@eu.mailinator.com")).toBe(true);
    expect(isThrowawayEmail("x@notmailinator.com")).toBe(false);
  });
});
