// Partner alerts for new and reversed earnings: sent once per earning, never
// for held or adjustment rows, never repeated after an admin already told them.
import { describe, expect, it, vi } from "vitest";

vi.mock("./publicLinkSecrets.js", () => ({ publicLinkSigningSecret: () => "test-secret" }));

import { earningRef } from "./salesReference.js";
import { sendEarningNotices } from "./salesEarningNotices.js";

const NOW = new Date("2026-12-18T10:00:00Z");

function row(id: number, over: Record<string, unknown> = {}) {
  return {
    id, type: "DISTRIBUTION_REFERRAL", commissionAmount: "4500.00", currency: "TZS", reversalReason: null,
    salesPartner: { userId: 40 + id }, property: { title: "Salam Sana Apartments" }, ...over,
  };
}

function makeDb({ earned = [] as any[], reversed = [] as any[], sent = [] as any[] } = {}) {
  return {
    salesCommission: {
      findMany: vi.fn(async ({ where }: any) => (where.status === "REVERSED" ? reversed : earned)),
    },
    notification: { findMany: vi.fn(async () => sent) },
  };
}

describe("earning notices", () => {
  it("tells the partner once about a new earning, with an opaque reference and no ids", async () => {
    const db = makeDb({ earned: [row(1)] });
    const notify = vi.fn(async () => undefined);
    const result = await sendEarningNotices(db, notify, NOW);
    expect(result).toEqual({ earned: 1, reversed: 0 });
    expect(notify).toHaveBeenCalledWith(41, "sales_partner_commission_earned", expect.objectContaining({
      commissionRef: earningRef(1), stream: "Collection referral", amount: 4500, propertyName: "Salam Sana Apartments",
    }));
    // The earning query never looks at held, adjustment or reversed rows.
    const where = db.salesCommission.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ heldForReviewAt: null, type: { not: "MANUAL_ADJUSTMENT" }, status: { notIn: ["REVERSED", "CANCELLED"] } });
  });

  it("does not repeat an alert already sent for that earning", async () => {
    const db = makeDb({
      earned: [row(1), row(2)],
      sent: [
        { meta: { notificationKind: "sales_partner_commission_earned", commissionRef: earningRef(1) } },
        // A released held referral was already announced by the admin's release.
        { meta: { notificationKind: "sales_referral_released", commissionRef: earningRef(2) } },
      ],
    });
    const notify = vi.fn(async () => undefined);
    expect(await sendEarningNotices(db, notify, NOW)).toEqual({ earned: 0, reversed: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it("tells the partner about a reversal, without the booking number", async () => {
    const db = makeDb({ reversed: [row(3, { reversalReason: "Booking #9033 was cancelled or refunded." })] });
    const notify = vi.fn(async () => undefined);
    expect(await sendEarningNotices(db, notify, NOW)).toEqual({ earned: 0, reversed: 1 });
    expect(notify).toHaveBeenCalledWith(43, "sales_partner_commission_reversed", expect.objectContaining({
      commissionRef: earningRef(3), reason: "Booking was cancelled or refunded.",
    }));
  });

  it("skips a reversal an admin already explained, and leaves fresh reversals to the admin's own alert", async () => {
    const db = makeDb({
      reversed: [row(4)],
      sent: [{ meta: { notificationKind: "sales_referral_rejected", commissionRef: earningRef(4) } }],
    });
    const notify = vi.fn(async () => undefined);
    expect(await sendEarningNotices(db, notify, NOW)).toEqual({ earned: 0, reversed: 0 });
    const reversedWhere = db.salesCommission.findMany.mock.calls[1][0].where;
    expect(reversedWhere.reversedAt.lte.getTime()).toBeLessThan(NOW.getTime());
  });

  it("a failed send is not counted and does not stop the others", async () => {
    const db = makeDb({ earned: [row(5), row(6)] });
    const notify = vi.fn(async (userId: number) => { if (userId === 45) throw new Error("down"); });
    expect(await sendEarningNotices(db, notify, NOW)).toEqual({ earned: 1, reversed: 0 });
  });

  it("does nothing when nothing is new", async () => {
    const db = makeDb();
    expect(await sendEarningNotices(db, vi.fn(), NOW)).toEqual({ earned: 0, reversed: 0 });
    expect(db.notification.findMany).not.toHaveBeenCalled();
  });
});
