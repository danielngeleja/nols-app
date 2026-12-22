import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ booking: { findMany: vi.fn(), count: vi.fn() }, property: { groupBy: vi.fn(), findMany: vi.fn() } }));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../lib/customerBookingReference", () => ({ customerBookingReference: (id: number) => `bk_test${id}` }));

import { ask } from "../lib/twiga";
import { personalHello } from "../lib/twiga/hello";

const NOW = new Date("2026-12-22T09:00:00Z");
const row = (id: number, status: string, checkIn: string, checkOut: string, title = "Coral Hotel") => ({ id, status, checkIn: new Date(checkIn), checkOut: new Date(checkOut), property: { title } });
const hello = (rows: unknown[]) => { db.booking.findMany.mockResolvedValue(rows); return personalHello(7, "USER", NOW); };

beforeEach(() => vi.clearAllMocks());

describe("what Twiga says to someone it knows", () => {
  it("reads only the caller's own bookings, and leaves payments in progress alone", async () => {
    await hello([]);
    const where = db.booking.findMany.mock.calls[0][0].where;
    expect(where.userId).toBe(7);
    const unpaid = where.OR.find((w: any) => w.status === "NEW");
    expect(unpaid.invoices.none.status.in).toContain("PROCESSING");
    expect(unpaid.paymentReconciliationCase).toEqual({ is: null });
  });

  it("counts the days in East Africa Time", async () => {
    // 23 December stored either as midnight UTC or as midnight in East Africa Time.
    for (const day of ["2026-12-23T00:00:00Z", "2026-12-22T21:00:00Z"]) {
      expect((await hello([row(1, "CONFIRMED", day, "2026-12-26T00:00:00Z")]))?.ask).toBe("Coral Hotel is tomorrow");
    }
    expect((await hello([row(1, "CONFIRMED", "2026-12-22T00:00:00Z", "2026-12-26T00:00:00Z")]))?.ask).toBe("Coral Hotel is today");
    expect((await hello([row(1, "CONFIRMED", "2026-12-25T00:00:00Z", "2026-12-26T00:00:00Z")]))?.ask).toBe("Coral Hotel is in 3 days");
  });

  it("puts what matters now first, and uses booking references, never row ids", async () => {
    const past = row(1, "CHECKED_OUT", "2026-12-10T00:00:00Z", "2026-12-12T00:00:00Z", "Old Inn");
    const coming = row(2, "CONFIRMED", "2026-12-24T00:00:00Z", "2026-12-26T00:00:00Z");
    const unpaid = row(3, "NEW", "2026-12-29T00:00:00Z", "2026-12-30T00:00:00Z", "Paje House");
    const here = row(4, "CHECKED_IN", "2026-12-20T00:00:00Z", "2026-12-23T00:00:00Z", "Lake Lodge");
    expect((await hello([past, coming, unpaid, here]))?.ask).toBe("Enjoying Lake Lodge?");
    expect((await hello([past, coming, unpaid]))?.ask).toBe("Still want Paje House?");
    const next = await hello([past, coming]);
    expect(next?.ask).toBe("Coral Hotel is in 2 days");
    expect(next?.picks[0][1]).toBe("/account/bookings/bk_test2");
    expect((await hello([past]))?.ask).toBe("How was Old Inn?");
    expect(await hello([])).toBeNull();
  });

  it("tells an owner about today's arrivals only", async () => {
    db.booking.count.mockResolvedValue(2);
    expect((await personalHello(7, "OWNER", NOW))?.ask).toBe("2 bookings arrive today");
    expect(db.booking.count.mock.calls[0][0].where.property).toEqual({ ownerId: 7 });
    db.booking.count.mockResolvedValue(0);
    expect(await personalHello(7, "OWNER", NOW)).toBeNull();
  });

  it("only offers questions Twiga can answer", async () => {
    for (const text of ["What time is check-out?", "What time is check-in?", "How do I check a guest in?", "How do I get an airport pickup?", "What payment methods do you accept?"]) expect(ask(text).entryId, text).toBeTruthy();
  });
});
