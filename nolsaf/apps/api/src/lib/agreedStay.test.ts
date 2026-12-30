import { beforeEach, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({
  booking: { findUnique: vi.fn() }, bookingRelocation: { findMany: vi.fn() }, systemSetting: { findUnique: vi.fn(async () => ({ commissionPercent: 10 })) },
  invoice: { findFirst: vi.fn(async () => null), create: vi.fn(async ({ data }: any) => ({ id: 1, ...data })) }, $transaction: vi.fn(async (run: any): Promise<any> => run(db)),
}));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
import { ensureOwnerClaimDraft } from "../services/payouts/release.js";
import { agreedStay } from "./agreedStay.js";

const deal = (paid: number, agreedTotal: number, estimatedOwnerNet: number, reconciledAt: Date | null = null) => ({ bookingId: 7, settlement: { paid, agreedTotal, estimatedOwnerNet, reconciledAt } });
beforeEach(() => {
  vi.clearAllMocks();
  db.booking.findUnique.mockResolvedValue({ id: 7, checkIn: new Date("2027-01-02"), checkOut: new Date("2027-01-04"), totalAmount: 1000000, includeTransport: false, property: { ownerId: 22, basePrice: 1, services: { commissionPercent: 10 } }, code: { id: 3 } });
});
it.each([
  ["cheaper", [deal(1000000, 800000, 727272.73)], 727272.73],
  ["dearer", [deal(1000000, 1000000, 954545.45)], 954545.45],
  ["never moved", [], 909090.91],
])("claims the agreed payout for a stay whose new place is %s", async (_name, moves, claimed) => {
  db.bookingRelocation.findMany.mockResolvedValue(moves);
  await ensureOwnerClaimDraft(7);
  expect(db.invoice.create.mock.calls[0][0].data).toMatchObject({ ownerId: 22, netPayable: claimed, total: claimed });
});
it("makes no claim at all when the agreement cannot be read", async () => {
  db.bookingRelocation.findMany.mockRejectedValue(new Error("down"));
  await expect(ensureOwnerClaimDraft(7)).rejects.toThrow("down");
  expect(db.invoice.create).not.toHaveBeenCalled();
});
it("adds up the refunds of a stay moved twice", async () => {
  db.bookingRelocation.findMany.mockResolvedValue([deal(1000000, 900000, 818181.82, new Date()), deal(900000, 800000, 727272.73)]);
  expect(await agreedStay(7)).toEqual({ ownerNet: 727272.73, worth: 800000, refund: 200000, refundedAt: null });
});
