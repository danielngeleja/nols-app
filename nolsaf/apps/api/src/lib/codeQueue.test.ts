import { describe, expect, it, vi } from "vitest";
import { placeAsk, placeCase, readQueue } from "./codeQueue.js";

const NOW = Date.parse("2026-12-28T12:00:00Z"), at = (day: number, hour = 9) => new Date(Date.UTC(2026, 11, day, hour));
const row = (status: string, over: any = {}) => ({ status, resolution: null, updatedAt: new Date(NOW - 60_000), checkOut: at(30), ...over });

describe("where a guest is stuck", () => {
  it("puts each case at money, room, code or guest", () => {
    const say = (r: any, evidence: string) => Object.values(placeCase(r, evidence, NOW)).join(" ");
    expect(say(row("UNVERIFIED_REPORT"), "AWAITING_PROVIDER")).toBe("0 PROOF");
    expect(say(row("OPEN"), "PROCESSING")).toBe("0 PAYMENT");
    expect(say(row("OPEN"), "CLOSED_BOOKING")).toBe("0 CANCELLED");
    expect(say(row("INVENTORY_CONFLICT"), "PAID_NEEDS_REPAIR")).toBe("1 ROOM");
    expect(say(row("REFUND_REQUIRED"), "VERIFIED_EVENT")).toBe("1 REFUND");
    expect(say(row("OPEN", { checkOut: at(26) }), "VERIFIED_EVENT")).toBe("1 STAY_ENDED");
    expect(say(row("AWAITING_PROVIDER"), "PAID_NEEDS_REPAIR")).toBe("2 NOT_MADE");
    expect(say(row("OPEN"), "CODE_READY")).toBe("3 READY");
    expect(say(row("REPAIRING"), "VERIFIED_EVENT")).toBe("2 WORKING");
    expect(say(row("SENDING_CODE", { updatedAt: new Date(NOW - 11 * 60_000) }), "CODE_READY")).toBe("3 STUCK");
    expect(say(row("RESOLVED", { resolution: "NOT_PAID" }), "AWAITING_PROVIDER")).toBe("0 NOT_PAID");
    expect(say(row("RESOLVED"), "CODE_READY")).toBe("4 SENT");
  });
  it("offers no sending once the stay no longer waits for check-in", () => {
    expect(placeAsk("NEEDS_REVIEW", true)).toEqual({ stop: 3, why: "SAME_CONTACT" });
    expect(placeAsk("UNREACHABLE", false).why).toBe("OVER");
    expect(placeAsk("SENT", false).stop).toBe(4);
  });
});

describe("one queue from two tables", () => {
  const table = (rows: any[], groups: any[]) => ({ findMany: vi.fn(async ({ take }: any) => rows.slice(0, take)), count: vi.fn(async () => rows.length), groupBy: vi.fn(async () => groups.map(([status, n]) => ({ status, _count: { _all: n } }))) });
  const cases = table([{ id: 1, createdAt: at(1) }, { id: 2, createdAt: at(3) }], [["OPEN", 2], ["UNVERIFIED_REPORT", 1], ["RESOLVED", 5]]);
  const asks = table([{ id: 7, createdAt: at(2) }], [["UNREACHABLE", 1], ["SENT", 4], ["REJECTED", 1]]);
  it("puts the longest wait first and pages across both", async () => {
    const db = { bookingPaymentCase: cases, guestCodeRequest: asks }, get = (page: number) => readQueue(db, { tab: "NEEDS", page, size: 2, q: "" }, new Date(NOW));
    expect((await get(1)).heads.map((h) => h.kind + h.id)).toEqual(["CASE1", "ASK7"]);
    expect((await get(2)).heads.map((h) => h.kind + h.id)).toEqual(["CASE2"]);
    expect(await get(1)).toMatchObject({ total: 3, pending: false, counts: { NEEDS: 3, PROOF: 1 } });
  });
  it("still shows cases when the request table is missing, but not when the database is down", async () => {
    const gone = (code: string) => { const fail = vi.fn(async () => { throw Object.assign(new Error("no"), { code }); }); return { findMany: fail, count: fail, groupBy: fail }; };
    const got = await readQueue({ bookingPaymentCase: cases, guestCodeRequest: gone("P2021") }, { tab: "NEEDS", page: 1, size: 9, q: "" });
    expect(got).toMatchObject({ pending: true, total: 2 });
    await expect(readQueue({ bookingPaymentCase: cases, guestCodeRequest: gone("P1001") }, { tab: "NEEDS", page: 1, size: 9, q: "" })).rejects.toThrow();
  });
});
