import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ audit: vi.fn(), last: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: { auditLog: { findFirst: h.last } } }));
vi.mock("./audit.js", () => ({ audit: h.audit }));
import { bookingsInNeed, doorOf, doorsFor, placeTry, saveCodeTry } from "./bookingDoor.js";

const NOW = new Date("2026-12-28T12:00:00Z"), at = (iso: string) => new Date(`2026-12-${iso}:00Z`);
const stay = (over: any = {}) => ({
  id: 1, status: "CONFIRMED", createdAt: at("20T08:00"), checkIn: at("28T09:00"), checkOut: at("30T07:00"), property: { ownerId: 5 },
  invoices: [{ status: "PAID", paidAt: at("20T08:05") }], code: { generatedAt: at("20T08:06"), usedAt: null, usedByOwner: null }, ...over,
});
const tried = (when: string, result: any, bookingId: number | null = null) => ({ at: at(when), ownerId: 5, result, bookingId });
const door = (b: any, tries: any[] = [], events: any[] = [], waiting = false) => doorOf(b, tries, events, waiting, NOW);

beforeEach(() => vi.clearAllMocks());

describe("where a wrong code belongs", () => {
  const S = (id: number, usedAt: string | null = null, ownerId = 5) => ({ id, ownerId, checkIn: at("28T09:00"), checkOut: at("30T07:00"), usedAt: usedAt ? at(usedAt) : null });
  it("goes to the guest who came in within the hour, else to the only guest due, else to nobody", () => {
    expect(placeTry(tried("28T10:00", "WRONG"), [S(1), S(2, "28T10:20")], [])).toBe(2);
    expect(placeTry(tried("28T10:00", "WRONG"), [S(1), S(2)], [tried("28T10:05", "READY", 1)])).toBe(1);
    expect(placeTry(tried("28T10:00", "WRONG"), [S(1), S(3, null, 6)], [])).toBe(1);
    expect(placeTry(tried("28T10:00", "WRONG"), [S(1), S(2)], [])).toBeNull();
    expect(placeTry(tried("28T10:00", "WRONG"), [S(1), S(2, "28T11:30")], [])).toBeNull();
    expect(placeTry(tried("28T10:00", "WRONG"), [S(9, null, 6)], [])).toBeNull();
  });
});

describe("the door of a stay", () => {
  it("tells tries before the check-in and drops the repeats around it", () => {
    const got = door(stay({ status: "CHECKED_IN", code: { generatedAt: at("20T08:06"), usedAt: at("28T11:09"), usedByOwner: true } }), [tried("28T11:08", "READY"), tried("28T11:05", "WRONG"), tried("28T11:06", "WRONG"), tried("28T11:30", "USED")]);
    expect(got.owner.map((e) => e.kind)).toEqual(["WRONG", "WRONG", "IN"]);
    expect(got.guest.map((e) => e.kind)).toEqual(["PAID", "CODE"]);
    expect(got).toMatchObject({ watched: true, need: null });
    expect(got.owner[2].by).toBeUndefined();
  });
  it("asks for an admin only when something is wrong", () => {
    expect(door(stay()).need).toBeNull();
    expect(door(stay(), [tried("28T11:00", "LOCKED")]).need).toBe("LOCKED");
    expect(door(stay({ checkIn: at("27T09:00") })).need).toBe("NO_TRY");
    expect(door(stay({ checkIn: at("27T09:00") }), [tried("27T11:00", "WRONG")]).need).toBe("NOT_IN");
    expect(door(stay({ checkIn: at("24T09:00"), checkOut: at("26T07:00") })).need).toBe("NEVER_IN");
    expect(door(stay({ status: "CHECKED_IN", checkIn: at("24T09:00"), checkOut: at("26T07:00") })).need).toBe("OVERSTAY");
    expect(door(stay(), [], [], true).need).toBe("CODE");
    expect(door(stay({ checkIn: at("27T21:30") })).need).toBeNull(); // 28 December in East Africa
  });
  it("reads payment tries, codes sent again and a check-in without a time", () => {
    expect(door(stay({ status: "NEW", code: null, invoices: [{ status: "REQUESTED" }] })).guest[0].kind).toBe("UNPAID");
    expect(door(stay({ status: "NEW", code: null, invoices: [{ status: "PAID" }] }))).toMatchObject({ need: "PAYMENT", guest: [{ kind: "CHECK_PAYMENT" }] });
    expect(door(stay(), [], [{ action: "OWNER_REQUESTED_GUEST_CHECKIN_CODE", at: NOW, outcome: "SENT" }]).guest.map((e) => e.kind)).toEqual(["PAID", "CODE", "SENT_AGAIN"]);
    const old = door(stay({ status: "CHECKED_OUT" }));
    expect(old.owner).toEqual([{ kind: "IN", at: null }, { kind: "OUT", at: null }]);
    expect(old.watched).toBe(false);
  });
});

describe("saving and reading", () => {
  it("saves a try without the code, and the same look at a pass only once", async () => {
    h.last.mockResolvedValue({ afterJson: { result: "EARLY" } });
    saveCodeTry({} as any, "WRONG"); saveCodeTry({} as any, "EARLY", 1); saveCodeTry({} as any, "READY", 1);
    await vi.waitFor(() => expect(h.audit).toHaveBeenCalledTimes(2));
    expect(h.audit.mock.calls.map((c) => c.slice(1))).toEqual(expect.arrayContaining([["BOOKING_CODE_TRY", "BOOKING", null, { result: "WRONG" }, null], ["BOOKING_CODE_TRY", "BOOKING", null, { result: "READY" }, 1]]));
    h.audit.mockRejectedValue(new Error("down"));
    expect(() => saveCodeTry({} as any, "WRONG")).not.toThrow();
  });
  it("puts loose wrong codes on the right stay of a page, and finds who needs help", async () => {
    const row = (result: string, when: string, entityId: number | null) => ({ actorId: 5, entityId, afterJson: { result }, createdAt: at(when) });
    const db: any = {
      auditLog: { findMany: vi.fn(async ({ where }: any) => (where.action === "BOOKING_CODE_TRY" ? (where.entityId?.in || where.entityId?.not === null ? [] : [row("WRONG", "28T10:00", null), row("LOCKED", "28T10:01", null)]) : [])) },
      booking: { findMany: vi.fn(async ({ where }: any) => (where.property ? [stay()] : where.id ? [{ id: 1 }] : where.status === "CHECKED_IN" ? [{ id: 8 }] : where.status === "NEW" ? [{ id: 9, status: "NEW", createdAt: at("20T08:00"), invoices: [{ status: "PROCESSING" }] }] : [])) },
      guestCodeRequest: { findMany: vi.fn(async () => { throw new Error("no table"); }) },
    };
    expect((await doorsFor(db, [stay()], NOW)).get(1)).toMatchObject({ need: "LOCKED", owner: [{ kind: "WRONG" }, { kind: "LOCKED" }] });
    expect((await bookingsInNeed(db, NOW)).sort()).toEqual([1, 8, 9]);
    expect(await doorsFor(db, [], NOW)).toEqual(new Map());
  });
});
