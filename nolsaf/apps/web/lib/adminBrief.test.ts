import { describe, expect, it } from "vitest";
import { sayNothingWaiting, sayQueue, type BriefQueue } from "./adminBrief";

const queue = (key: string, count: number | null): BriefQueue => ({ key, count, href: "/", why: "" });

describe("admin brief", () => {
  it("speaks one and many", () => {
    expect(sayQueue("listings", 1)).toBe("1 listing waits for your review");
    expect(sayQueue("payouts", 2)).toBe("2 owner payouts are ready to send");
    expect(sayQueue("somethingNew", 3)).toBe("3 items wait");
  });
  it("says all clear only when every queue was read", () => {
    expect(sayNothingWaiting([queue("listings", 0), queue("payouts", 0)], true).state).toBe("clear");
    expect(sayNothingWaiting([queue("listings", 0), queue("payouts", null)], false).state).toBe("checking");
    expect(sayNothingWaiting([queue("listings", 0), queue("payouts", null)], true)).toEqual({ state: "unread", text: "Could not check payouts" });
    expect(sayNothingWaiting([queue("listings", null), queue("payouts", null)], true).text).toBe("Could not check 2 lists");
  });
});
