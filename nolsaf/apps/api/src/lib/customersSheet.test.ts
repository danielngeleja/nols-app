import { describe, expect, it, vi } from "vitest";
import { customerFilters, customersOrder, customersPicture, stagePages } from "./customersSheet.js";

describe("which customers a filter means", () => {
  it("calls either contact verified, and neither not verified", () => {
    expect(customerFilters({ verified: "yes" })).toEqual([{ OR: [{ emailVerifiedAt: { not: null } }, { phoneVerifiedAt: { not: null } }] }]);
    expect(customerFilters({ verified: "no" })).toEqual([{ emailVerifiedAt: null, phoneVerifiedAt: null }]);
  });
  it("counts a tour, a group stay or a ride as booked", () => {
    expect((customerFilters({ booked: "yes" })[0] as any).OR).toHaveLength(4);
    expect((customerFilters({ booked: "no" })[0] as any).AND).toHaveLength(4);
  });
  it("adds nothing for a value it does not know", () => {
    expect(customerFilters({ verified: "maybe", booked: ["yes"], from: "soon" })).toEqual([]);
    expect(customersOrder({ sortBy: "email; drop" })).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
  });
});
describe("a page over the three stages", () => {
  const counts = { PAID: 3, TRIED: 4, NEVER: 20 };
  it("runs on from one stage to the next, missing nobody", () => {
    expect(stagePages(counts, 0, 10)).toEqual([{ stage: "PAID", skip: 0, take: 3 }, { stage: "TRIED", skip: 0, take: 4 }, { stage: "NEVER", skip: 0, take: 3 }]);
    expect(stagePages(counts, 10, 10)).toEqual([{ stage: "NEVER", skip: 3, take: 10 }]);
    expect(stagePages(counts, 5, 5)).toEqual([{ stage: "TRIED", skip: 2, take: 2 }, { stage: "NEVER", skip: 0, take: 3 }]);
  });
  it("stops at the end", () => expect(stagePages(counts, 27, 10)).toEqual([]));
});
it("counts money only for stays that were paid", async () => {
  const zero = vi.fn().mockResolvedValue(0);
  const db = {
    user: { count: zero, findMany: vi.fn().mockResolvedValue([]) }, tourBooking: { count: vi.fn().mockResolvedValue(27) }, groupBooking: { count: zero }, transportBooking: { count: zero },
    booking: { groupBy: vi.fn(async ({ by }: any) => by[0] === "status"
      ? [["NEW", 5, 900], ["CHECKED_OUT", 2, 200], ["CANCELED", 1, 70], ["CONFIRMED", 1, 100]].map(([status, n, sum]) => ({ status, _count: { _all: n }, _sum: { totalAmount: sum } }))
      : [{ userId: 1, _count: { _all: 2 } }, { userId: 2, _count: { _all: 1 } }]) },
  };
  const picture = await customersPicture(db as any);
  expect([picture.paidForStays, picture.paid, picture.repeat, picture.services.stays, picture.services.tours]).toEqual([300, 2, 1, 9, 27]);
  expect(picture.months).toHaveLength(12);
});
it("fails instead of showing a zero", async () => {
  const none = vi.fn().mockResolvedValue(0), db = { user: { count: none, findMany: vi.fn().mockResolvedValue([]) }, booking: { groupBy: vi.fn().mockResolvedValue([]) }, tourBooking: { count: vi.fn().mockRejectedValue(new Error("down")) }, groupBooking: { count: none }, transportBooking: { count: none } };
  await expect(customersPicture(db as any)).rejects.toThrow("down");
});
