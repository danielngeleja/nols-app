import { describe, expect, it } from "vitest";
import { leaseStartsByTerm, earliestLeaseStart, leaseBlockRange, leaseCalendarRefusal, monthlyPriorityRefusal, optionCapacity, syncLeaseBlock } from "./leaseBlock.js";

const TODAY = "2027-01-10";
const NOW = new Date("2027-01-10T08:00:00Z");
const d = (day: string) => new Date(`${day}T00:00:00Z`);

// Two "Studio" rooms and one "Penthouse" on the nightly listing.
const ROOMS = [
  { code: "Studio", roomType: "Studio", rooms: 2, bookingMode: "ROOM" },
  { code: "Penthouse", roomType: "Penthouse", rooms: 1, bookingMode: "ROOM" },
];

/** In-memory stand-in for the Prisma calls lease blocks use. */
function memoryDb(seed: { bookings?: any[]; blocks?: any[]; tenancies?: any[]; listing?: any; rentalMode?: string } = {}) {
  const bookings = seed.bookings ?? [];
  const blocks: any[] = (seed.blocks ?? []).map((b, i) => ({ id: i + 1, migratedReservationId: null, tenancyId: null, ...b }));
  const tenancies: any[] = seed.tenancies ?? [];
  let nextBlockId = 100;
  const property = { id: 9, rentalMode: seed.rentalMode ?? "NIGHTLY", roomsSpec: ROOMS, longStayListing: seed.listing ?? { kind: "ADDON", turnoverDays: 2 } };
  const matchTenancy = (t: any, where: any) =>
    (where.id == null || (typeof where.id === "object" ? (where.id.not == null || t.id !== where.id.not) && (where.id.in == null || where.id.in.includes(t.id)) : t.id === where.id))
    && (where.propertyId == null || t.propertyId === where.propertyId)
    && (where.tenantId == null || t.tenantId === where.tenantId)
    && (where.moveInDate == null || +t.moveInDate === +where.moveInDate)
    && (where.endDate == null || +t.endDate === +where.endDate)
    && (where.status?.in == null || where.status.in.includes(t.status));
  return {
    blocks,
    property: { findUnique: async () => property },
    booking: {
      findMany: async ({ where }: any) => bookings.filter((b) => {
        const paid = ["CONFIRMED", "PENDING_CHECKIN", "CHECKED_IN"].includes(b.status);
        const fresh = b.status === "NEW" && b.createdAt >= where.OR[1].createdAt.gte;
        return paid || fresh;
      }),
    },
    propertyAvailabilityBlock: {
      findMany: async () => blocks,
      findUnique: async ({ where }: any) => blocks.find((b) => b.tenancyId === where.tenancyId) ?? null,
      create: async ({ data }: any) => { const row = { id: nextBlockId++, migratedReservationId: null, ...data }; blocks.push(row); return row; },
      update: async ({ where, data }: any) => { const row = blocks.find((b) => b.id === where.id); Object.assign(row, data); return row; },
      delete: async ({ where }: any) => { blocks.splice(blocks.findIndex((b) => b.id === where.id), 1); },
    },
    tenancy: {
      findUnique: async ({ where }: any) => tenancies.find((t) => t.id === where.id) ?? null,
      findFirst: async ({ where }: any) => tenancies.find((t) => matchTenancy(t, where)) ?? null,
      findMany: async ({ where }: any) => tenancies.filter((t) => matchTenancy(t, where)),
    },
  };
}

const STUDIO = { propertyId: 9, roomCode: "Studio", maxLeases: 2 };

describe("monthly calendar choices", () => {
  it("uses exact month ends and turnover for every candidate duration", async () => {
    const db = memoryDb({ bookings: [{ roomCode: "Studio", roomsQty: 2, status: "CONFIRMED",
      checkIn: d("2027-05-02"), checkOut: d("2027-05-05") }] });
    const result = await leaseStartsByTerm(db, STUDIO, ROOMS, "2027-01-31", "2027-02-02", [3, 6], 2);
    expect(result[3]).toEqual(["2027-01-31"]);
    expect(result[6]).toEqual([]);
  });
  it("refuses an extension over a paid nightly stay", async () => {
    const db = memoryDb({ listing: { kind: "ADDON", turnoverDays: 5 },
      tenancies: [{ id: 1, propertyId: 9, tenantId: 2, status: "ACTIVE", roomCode: "Studio",
        moveInDate: d("2027-02-01"), endDate: d("2027-05-01") }],
      blocks: [{ tenancyId: 1, startDate: d("2027-02-01"), endDate: d("2027-05-03"), roomCode: "Studio" }],
      bookings: [{ roomCode: "Studio", roomsQty: 2, status: "CONFIRMED", checkIn: d("2027-05-03"), checkOut: d("2027-05-04") }] });
    await expect(syncLeaseBlock(db, 1, TODAY, true)).rejects.toThrow(/longer turnover/);
    expect(db.blocks[0].endDate).toEqual(d("2027-05-03"));
  });
});

describe("leaseBlockRange", () => {
  const lease = { moveInDate: d("2027-02-01"), endDate: d("2027-08-01") };

  it("holds nothing while only reserved, and move-in to end plus turnover once accepted", () => {
    expect(leaseBlockRange({ ...lease, status: "OFFERED" }, 2, { today: TODAY })).toBeNull();
    expect(leaseBlockRange({ ...lease, status: "ACCEPTED" }, 2, { today: TODAY })).toEqual({ start: "2027-02-01", end: "2027-08-03" });
    expect(leaseBlockRange({ ...lease, status: "ACTIVE" }, 0, { today: TODAY })).toEqual({ start: "2027-02-01", end: "2027-08-01" });
  });

  it("releases everything on cancel, and keeps no gap before the same tenant's renewal", () => {
    expect(leaseBlockRange({ ...lease, status: "CANCELLED" }, 2, { today: TODAY })).toBeNull();
    expect(leaseBlockRange({ ...lease, status: "ACTIVE" }, 2, { followedByRenewal: true, today: TODAY })).toEqual({ start: "2027-02-01", end: "2027-08-01" });
  });

  it("follows notice and an early move-out, and caps turnover at 7 days", () => {
    expect(leaseBlockRange({ moveInDate: d("2027-02-01"), endDate: d("2027-05-15"), status: "ENDING" }, 2, { today: TODAY })).toEqual({ start: "2027-02-01", end: "2027-05-17" });
    expect(leaseBlockRange({ ...lease, status: "ENDED", endedAt: d("2027-06-01") }, 2, { today: TODAY })).toEqual({ start: "2027-02-01", end: "2027-06-03" });
    expect(leaseBlockRange({ ...lease, status: "ACCEPTED" }, 30, { today: TODAY })?.end).toBe("2027-08-08");
  });

  it("keeps an overdue tenant's room held day by day past the end", () => {
    expect(leaseBlockRange({ moveInDate: d("2026-07-01"), endDate: d("2027-01-01"), status: "OVERDUE" }, 2, { today: TODAY })).toEqual({ start: "2026-07-01", end: "2027-01-13" });
  });
});

describe("optionCapacity", () => {
  it("counts the option's rooms; the whole place is one", () => {
    expect(optionCapacity(ROOMS, "Studio")).toBe(2);
    expect(optionCapacity(ROOMS, "studio")).toBe(2);
    expect(optionCapacity(ROOMS, "Penthouse")).toBe(1);
    expect(optionCapacity(ROOMS, "Missing")).toBe(0);
    expect(optionCapacity(ROOMS, null)).toBe(1);
  });
});

describe("leaseCalendarRefusal: nightly blocks monthly", () => {
  const range = { start: "2027-02-01", end: "2027-08-03" };

  it("fits beside one nightly guest when the option has two rooms, and refuses when both are taken", async () => {
    const one = memoryDb({ bookings: [{ status: "CONFIRMED", checkIn: d("2027-03-01"), checkOut: d("2027-03-04"), roomCode: "Studio", roomsQty: 1 }] });
    expect(await leaseCalendarRefusal(one, STUDIO, range, {}, NOW)).toBeNull();

    const two = memoryDb({ bookings: [{ status: "CONFIRMED", checkIn: d("2027-03-01"), checkOut: d("2027-03-04"), roomCode: "Studio", roomsQty: 2 }] });
    expect(await leaseCalendarRefusal(two, STUDIO, range, {}, NOW)).toMatch(/2027-03-01/);
  });

  it("ignores bookings of another room, and counts every kind of block on this one", async () => {
    const other = memoryDb({ bookings: [{ status: "CONFIRMED", checkIn: d("2027-03-01"), checkOut: d("2027-03-04"), roomCode: "Penthouse", roomsQty: 1 }] });
    expect(await leaseCalendarRefusal(other, { ...STUDIO, maxLeases: 1 }, range, {}, NOW)).toBeNull();

    const blocked = memoryDb({ blocks: [{ startDate: d("2027-04-01"), endDate: d("2027-04-05"), roomCode: "Studio", bedsBlocked: 2, source: "AIRBNB" }] });
    expect(await leaseCalendarRefusal(blocked, STUDIO, range, {}, NOW)).toMatch(/2027-04-01/);
  });

  it("treats an unpaid booking still at checkout as taken, but not a stale one", async () => {
    const fresh = memoryDb({ bookings: [{ status: "NEW", createdAt: new Date(NOW.getTime() - 5 * 60_000), checkIn: d("2027-03-01"), checkOut: d("2027-03-04"), roomCode: "Penthouse", roomsQty: 1 }] });
    expect(await leaseCalendarRefusal(fresh, { propertyId: 9, roomCode: "Penthouse", maxLeases: 1 }, range, {}, NOW)).toMatch(/2027-03-01/);

    const stale = memoryDb({ bookings: [{ status: "NEW", createdAt: new Date(NOW.getTime() - 3 * 3_600_000), checkIn: d("2027-03-01"), checkOut: d("2027-03-04"), roomCode: "Penthouse", roomsQty: 1 }] });
    expect(await leaseCalendarRefusal(stale, { propertyId: 9, roomCode: "Penthouse", maxLeases: 1 }, range, {}, NOW)).toBeNull();
  });

  it("allows only as many leases at once as the owner set", async () => {
    const leaseHold = { startDate: d("2027-01-15"), endDate: d("2027-07-17"), roomCode: "Studio", bedsBlocked: 1, source: "LONG_STAY", tenancyId: 50 };
    expect(await leaseCalendarRefusal(memoryDb({ blocks: [leaseHold] }), { ...STUDIO, maxLeases: 1 }, range, {}, NOW)).toMatch(/let on 2027-02-01/);
    expect(await leaseCalendarRefusal(memoryDb({ blocks: [leaseHold] }), STUDIO, range, {}, NOW)).toBeNull();
  });

  it("does not count the lease's own hold, and lets a renewal start on the previous end with no gap", async () => {
    const own = { startDate: d("2027-02-01"), endDate: d("2027-08-03"), roomCode: "Penthouse", bedsBlocked: 1, source: "LONG_STAY", tenancyId: 7 };
    const ctx = { propertyId: 9, roomCode: "Penthouse", maxLeases: 1 };
    expect(await leaseCalendarRefusal(memoryDb({ blocks: [own] }), ctx, range, { tenancyId: 7 }, NOW)).toBeNull();

    // Current lease ends 2027-02-01 and holds to 2027-02-03 for turnover; the same tenant renews from 2027-02-01.
    const previous = { startDate: d("2026-08-01"), endDate: d("2027-02-03"), roomCode: "Penthouse", bedsBlocked: 1, source: "LONG_STAY", tenancyId: 6 };
    const db = memoryDb({ blocks: [previous], tenancies: [{ id: 6, propertyId: 9, tenantId: 20, endDate: d("2027-02-01"), status: "ACTIVE" }] });
    expect(await leaseCalendarRefusal(db, ctx, range, { tenancyId: 8, tenantId: 20, moveIn: "2027-02-01" }, NOW)).toBeNull();
    // Another tenant still has to wait for the turnover days.
    expect(await leaseCalendarRefusal(db, ctx, range, { tenancyId: 8, tenantId: 21, moveIn: "2027-02-01" }, NOW)).toMatch(/2027-02-01/);
  });

  it("the whole place is taken by any booking on the property", async () => {
    const db = memoryDb({ bookings: [{ status: "CHECKED_IN", checkIn: d("2027-02-10"), checkOut: d("2027-02-12"), roomCode: "Penthouse", roomsQty: 1 }] });
    expect(await leaseCalendarRefusal(db, { propertyId: 9, roomCode: null, maxLeases: 1 }, range, {}, NOW)).toMatch(/2027-02-10/);
  });
});

describe("earliestLeaseStart", () => {
  it("returns the first day with a free run, after a nightly guest checks out", async () => {
    const db = memoryDb({ bookings: [{ status: "CONFIRMED", checkIn: d("2027-01-12"), checkOut: d("2027-01-20"), roomCode: "Penthouse", roomsQty: 1 }] });
    const start = await earliestLeaseStart(db, { propertyId: 9, roomCode: "Penthouse", maxLeases: 1 }, { from: "2027-01-12", searchDays: 60, runDays: 93, turnoverDays: 2 }, NOW);
    expect(start).toBe("2027-01-20");
  });

  it("returns null when no start in the window fits", async () => {
    const db = memoryDb({ bookings: [{ status: "CONFIRMED", checkIn: d("2027-01-12"), checkOut: d("2027-12-31"), roomCode: "Penthouse", roomsQty: 1 }] });
    expect(await earliestLeaseStart(db, { propertyId: 9, roomCode: "Penthouse", maxLeases: 1 }, { from: "2027-01-12", searchDays: 60, runDays: 93, turnoverDays: 2 }, NOW)).toBeNull();
  });
});

describe("syncLeaseBlock: monthly blocks nightly", () => {
  const base = { id: 7, publicRef: "tn_abcdefghijklmnopqrstuv", propertyId: 9, landlordId: 3, tenantId: 20, roomCode: "Studio", moveInDate: d("2027-02-01"), endDate: d("2027-08-01"), endedAt: null };

  it("writes one hold when accepted, moves it on notice, and removes it on cancel", async () => {
    const tenancy: any = { ...base, status: "OFFERED" };
    const db = memoryDb({ tenancies: [tenancy] });

    await syncLeaseBlock(db, 7, TODAY);
    expect(db.blocks).toHaveLength(0);

    tenancy.status = "ACCEPTED";
    await syncLeaseBlock(db, 7, TODAY);
    expect(db.blocks).toHaveLength(1);
    expect(db.blocks[0]).toMatchObject({ tenancyId: 7, propertyId: 9, ownerId: 3, roomCode: "Studio", source: "LONG_STAY", bedsBlocked: 1, startDate: d("2027-02-01"), endDate: d("2027-08-03") });
    expect(db.blocks[0].notes).not.toMatch(/20|Sarah/);

    await syncLeaseBlock(db, 7, TODAY);
    expect(db.blocks).toHaveLength(1);

    tenancy.status = "ENDING";
    tenancy.endDate = d("2027-05-15");
    await syncLeaseBlock(db, 7, TODAY);
    expect(db.blocks[0].endDate).toEqual(d("2027-05-17"));

    tenancy.status = "CANCELLED";
    await syncLeaseBlock(db, 7, TODAY);
    expect(db.blocks).toHaveLength(0);
  });

  it("writes nothing for a whole monthly-only home, and holds one unit of a multi-unit monthly home", async () => {
    const whole = memoryDb({ tenancies: [{ ...base, roomCode: null, status: "ACTIVE" }], rentalMode: "LONG_STAY", listing: { kind: "HOME", turnoverDays: 2 } });
    await syncLeaseBlock(whole, 7, TODAY);
    expect(whole.blocks).toHaveLength(0);
    const unit = memoryDb({ tenancies: [{ ...base, status: "ACTIVE" }], rentalMode: "LONG_STAY", listing: { kind: "HOME", turnoverDays: 2 } });
    await syncLeaseBlock(unit, 7, TODAY);
    expect(unit.blocks).toHaveLength(1);
    expect(unit.blocks[0]).toMatchObject({ tenancyId: 7, roomCode: "Studio" });
  });

  it("drops the turnover gap when the same tenant's renewal follows", async () => {
    const renewal = { ...base, id: 8, moveInDate: d("2027-08-01"), endDate: d("2028-02-01"), status: "ACCEPTED" };
    const db = memoryDb({ tenancies: [{ ...base, status: "ACTIVE" }, renewal] });
    await syncLeaseBlock(db, 7, TODAY);
    expect(db.blocks[0].endDate).toEqual(d("2027-08-01"));
  });
});

describe("monthlyPriorityRefusal", () => {
  const listing = { kind: "ADDON", addonStatus: "APPROVED", monthlyPriority: true, roomCode: "Studio" };

  it("lets nightly guests book the monthly room up to 60 days ahead, no further", () => {
    expect(monthlyPriorityRefusal(listing, { checkOut: d("2027-03-11"), roomCode: "Studio" }, ROOMS, TODAY)).toBeNull();
    expect(monthlyPriorityRefusal(listing, { checkOut: d("2027-03-13"), roomCode: "Studio" }, ROOMS, TODAY)).toMatch(/up to 2027-03-11/);
  });

  it("leaves other rooms, a priority switched off and an unapproved add-on alone", () => {
    expect(monthlyPriorityRefusal(listing, { checkOut: d("2027-06-01"), roomCode: "Penthouse" }, ROOMS, TODAY)).toBeNull();
    expect(monthlyPriorityRefusal({ ...listing, monthlyPriority: false }, { checkOut: d("2027-06-01"), roomCode: "Studio" }, ROOMS, TODAY)).toBeNull();
    expect(monthlyPriorityRefusal({ ...listing, addonStatus: "PENDING" }, { checkOut: d("2027-06-01"), roomCode: "Studio" }, ROOMS, TODAY)).toBeNull();
    expect(monthlyPriorityRefusal(null, { checkOut: d("2027-06-01"), roomCode: "Studio" }, ROOMS, TODAY)).toBeNull();
  });
});
