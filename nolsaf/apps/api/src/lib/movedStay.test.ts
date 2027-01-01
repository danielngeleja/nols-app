import { describe, expect, it, vi } from "vitest";
vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
import { movedCode, movedFrom } from "./movedStay.js";

const db = (moves: unknown[], logs: unknown[]) =>
  ({ bookingRelocation: { findMany: vi.fn(async () => moves) }, auditLog: { findMany: vi.fn(async () => logs) } }) as any;
const log = { entityId: 7, beforeJson: { ownerId: 11, oldCodeHash: "old" } };

describe("the code a move closed", () => {
  it("tells the old owner not to check the guest in, without naming the new place", async () => {
    const said = await movedCode("old", 11, db([{ bookingId: 7, fromOwnerId: 11 }], [log]));
    expect(said).toMatchObject({ bookingId: 7 });
    expect(said?.error).toMatch(/moved this guest to another place/);
  });
  it("tells the new owner that the guest has a newer code", async () => {
    expect((await movedCode("old", 22, db([{ bookingId: 7, fromOwnerId: 11 }], [log])))?.error).toMatch(/guest's old code/);
  });
  it("says nothing to an owner with no part in a move, and never reads the log for them", async () => {
    const store = db([], [log]);
    expect(await movedCode("old", 33, store)).toBeNull();
    expect(store.auditLog.findMany).not.toHaveBeenCalled();
  });
  it("does not match another code, or a move saved without one", async () => {
    const moves = [{ bookingId: 7, fromOwnerId: 11 }];
    expect(await movedCode("other", 11, db(moves, [log]))).toBeNull();
    expect(await movedCode("old", 11, db(moves, [{ entityId: 7, beforeJson: { ownerId: 11, oldCodeHash: null } }]))).toBeNull();
  });
  it("shows the guest the last place only", async () => {
    const at = new Date();
    const seen = await movedFrom([7], db([{ bookingId: 7, fromTitle: "First", closedAt: at }, { bookingId: 7, fromTitle: "Second", closedAt: at, settlement: { paid: 100, agreedTotal: 80, reconciledAt: null } }], []));
    expect(seen.get(7)).toEqual({ title: "Second", at, back: 20, backSent: false });
  });
});
