import { describe, expect, it } from "vitest";
import { leaseTime, renewTerms } from "./leaseTime";

const lease = (moveInDate: string, endDate: string, status = "ACTIVE", noticePeriodDays?: number) => ({
  status, offer: { moveInDate, termMonths: 6, endDate }, home: { title: "Home", area: "", terms: { noticePeriodDays } }
});
const now = new Date("2026-12-27T09:00:00Z");

describe("lease time", () => {
  it("fills the months that were lived", () => {
    const time = leaseTime(lease("2026-10-27", "2027-04-27"), now)!;
    expect(time.months).toEqual([1, 1, 0, 0, 0, 0]);
    expect(time.daysLeft).toBe(121);
    expect(time.canRenew).toBe(false);
    expect(time.renewFrom).toBe("2027-02-26");
  });

  it("opens the renewal on the day the API opens it", () => {
    expect(leaseTime(lease("2026-08-26", "2027-02-26"), now)!.canRenew).toBe(false);
    expect(leaseTime(lease("2026-08-25", "2027-02-25"), now)!.canRenew).toBe(true);
  });

  it("uses the notice days of the lease, and closes notice when the lease ends first", () => {
    expect(leaseTime(lease("2026-10-27", "2027-04-27", "ACTIVE", 60), now)).toMatchObject({ noticeDays: 60, leaveFrom: "2027-02-25" });
    expect(leaseTime(lease("2026-10-27", "2027-04-27"), now)).toMatchObject({ noticeDays: 30, leaveFrom: "2027-01-26" });
    expect(leaseTime(lease("2026-07-10", "2027-01-10"), now)!.leaveFrom).toBeNull();
  });

  it("allows neither after notice, and shows nothing outside a running lease", () => {
    expect(leaseTime(lease("2026-10-27", "2027-02-10", "ENDING"), now)).toMatchObject({ canRenew: false, leaveFrom: null });
    expect(leaseTime(lease("2026-10-27", "2027-02-10", "ENDING"), now)!.months).toHaveLength(4);
    for (const status of ["RESERVED", "MOVE_IN", "ENDED", "OVERDUE"]) expect(leaseTime(lease("2026-10-27", "2027-04-27", status), now)).toBeNull();
  });
});

describe("renewal lengths", () => {
  it("stays inside what the home allows", () => {
    const stay = { offer: { moveInDate: "2026-10-27", termMonths: 9, endDate: null }, home: { title: "", area: "", terms: { minTermMonths: 6, maxTermMonths: 12 } } };
    expect(renewTerms(stay)).toEqual([6, 9, 12]);
  });
});
