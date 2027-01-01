import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ owners: vi.fn(), partners: vi.fn(), settings: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({
  prisma: {
    ownerPayoutControl: { findMany: db.owners },
    salesPartnerProfile: { findMany: db.partners },
    systemSetting: { findUnique: db.settings },
  },
}));

import { accountNumberSearch } from "./accountSearch.js";
import { AUTOMATIC_OFF, PAYEE_PAUSED, payoutStops } from "./payoutStop.js";

beforeEach(() => {
  db.owners.mockReset().mockResolvedValue([]);
  db.partners.mockReset().mockResolvedValue([]);
  db.settings.mockReset().mockResolvedValue({ autoPayoutEnabled: true });
});

describe("payoutStops", () => {
  it("stops a paused owner and lets everyone else through", async () => {
    db.owners.mockResolvedValue([{ ownerId: 7 }]);
    const stops = await payoutStops([
      { id: 1, sourceType: "OWNER_WITHDRAWAL", payeeUserId: 7 },
      { id: 2, sourceType: "OWNER_WITHDRAWAL", payeeUserId: 8 },
    ]);
    expect([...stops]).toEqual([[1, PAYEE_PAUSED]]);
  });

  it("stops a paused sales partner's earnings only", async () => {
    db.partners.mockResolvedValue([{ userId: 7 }]);
    const stops = await payoutStops([
      { id: 1, sourceType: "SALES_PAYOUT", payeeUserId: 7 },
      { id: 2, sourceType: "DRIVER_TRIP", payeeUserId: 7 },
    ]);
    expect([...stops]).toEqual([[1, PAYEE_PAUSED]]);
  });

  it("stops automatic payouts, not admin ones, when the switch is off or unset", async () => {
    const rows = [
      { id: 1, sourceType: "OWNER_WITHDRAWAL", releaseLane: "AUTO", payeeUserId: 7 },
      { id: 2, sourceType: "OWNER_WITHDRAWAL", releaseLane: null, payeeUserId: 7 },
    ];
    expect((await payoutStops(rows)).size).toBe(0);
    for (const row of [{ autoPayoutEnabled: false }, null]) {
      db.settings.mockResolvedValue(row);
      expect([...(await payoutStops(rows))]).toEqual([[1, AUTOMATIC_OFF]]);
    }
  });

  it("throws when a pause cannot be read, instead of sending", async () => {
    db.owners.mockRejectedValue(new Error("connection lost"));
    await expect(payoutStops([{ id: 1, sourceType: "OWNER_INVOICE", payeeUserId: 7 }])).rejects.toThrow("connection lost");
  });
});

describe("accountNumberSearch", () => {
  it("answers the last four digits or the whole number", () => {
    expect(accountNumberSearch("3703")).toEqual({ accountNumber: { endsWith: "3703" } });
    expect(accountNumberSearch("+255 712 345 678")).toEqual({ accountNumber: { in: ["255712345678", "0712345678"] } });
    expect(accountNumberSearch("0712345678")).toEqual({ accountNumber: { in: ["0712345678", "255712345678"] } });
  });

  it("does not confirm part of a number", () => {
    for (const q of ["3", "370", "53703", "4053703", "Furaha", "%3703"]) expect(accountNumberSearch(q)).toBeNull();
  });
});
