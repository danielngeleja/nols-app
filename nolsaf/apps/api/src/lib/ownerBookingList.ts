import type { Prisma } from "@prisma/client";
import { ownerPayoutStage } from "../services/payouts/release.js";

/** Every stage an owner may look at. An unpaid (NEW) booking is never shown to them. */
export const BOOKING_STAGES = ["all", "waiting", "checked-in", "checked-out", "cancelled"] as const;
export type BookingStage = (typeof BOOKING_STAGES)[number];
export const CANCELLED = ["CANCELED", "CANCELLED"];
export const SHOWN = ["CONFIRMED", "CHECKED_IN", "CHECKED_OUT", ...CANCELLED];

/** Where a booking stands today. The page draws from this and works out nothing again. */
export type BookingGroup = "leaving" | "arriving" | "missed" | "staying" | "coming" | "passed" | "left" | "cancelled";

type Segment = {
  group: BookingGroup;
  stage: Exclude<BookingStage, "all">;
  where: Prisma.BookingWhereInput;
  orderBy: Prisma.BookingOrderByWithRelationInput[];
};

/**
 * The list in the order an owner needs it: what today asks for, who is in the
 * house, who is coming, then what is finished. The parts never overlap, and
 * together they hold every shown booking once.
 */
export function bookingSegments(today: { start: Date; end: Date }): Segment[] {
  const { start, end } = today;
  return [
    // Late guests first: their check-out is the oldest.
    { group: "leaving", stage: "checked-in", where: { status: "CHECKED_IN", checkOut: { lt: end } }, orderBy: [{ checkOut: "asc" }, { id: "asc" }] },
    { group: "arriving", stage: "waiting", where: { status: "CONFIRMED", checkIn: { gte: start, lt: end } }, orderBy: [{ checkIn: "asc" }, { id: "asc" }] },
    // Paid, the day has passed, and the code can still be checked.
    { group: "missed", stage: "waiting", where: { status: "CONFIRMED", checkIn: { lt: start }, checkOut: { gte: start } }, orderBy: [{ checkIn: "asc" }, { id: "asc" }] },
    { group: "staying", stage: "checked-in", where: { status: "CHECKED_IN", checkOut: { gte: end } }, orderBy: [{ checkOut: "asc" }, { id: "asc" }] },
    { group: "coming", stage: "waiting", where: { status: "CONFIRMED", checkIn: { gte: end } }, orderBy: [{ checkIn: "asc" }, { id: "asc" }] },
    { group: "passed", stage: "waiting", where: { status: "CONFIRMED", checkIn: { lt: start }, checkOut: { lt: start } }, orderBy: [{ checkOut: "desc" }, { id: "desc" }] },
    { group: "left", stage: "checked-out", where: { status: "CHECKED_OUT" }, orderBy: [{ checkOut: "desc" }, { id: "desc" }] },
    { group: "cancelled", stage: "cancelled", where: { status: { in: CANCELLED } }, orderBy: [{ checkIn: "desc" }, { id: "desc" }] },
  ];
}

/** Which rows of which part make up one page, when the parts are read one after another. */
export function pageOver(counts: number[], skip: number, take: number): Array<{ index: number; skip: number; take: number }> {
  const out: Array<{ index: number; skip: number; take: number }> = [];
  let before = 0;
  let left = take;
  counts.forEach((count, index) => {
    const from = Math.max(0, skip - before);
    const n = Math.min(left, count - from);
    if (n > 0) {
      out.push({ index, skip: from, take: n });
      left -= n;
    }
    before += count;
  });
  return out;
}

export type PayoutStep = { state: "none" | "opens" | "ready" | "hold" | "moving" | "paid"; at: Date | null };

/** The owner's money for one booking, read the same way as the payouts page. */
export function payoutStep(input: {
  claim: { status: string; netPayable: unknown; paidAt: Date | null } | null;
  release: { status: string; lane: string | null; holdReason: string | null; releaseAt: Date; handoffStatus: string | null } | null;
  portions: Array<{ grossAmount: unknown; transferStatus: string | null; transferPaidAt: Date | null }>;
}): PayoutStep {
  const { claim, release, portions } = input;
  if (claim?.status === "PAID") return { state: "paid", at: claim.paidAt };
  if (!release) return { state: "none", at: null };
  if (portions.length && release.status === "AVAILABLE") {
    const taken = portions.reduce((sum, p) => sum + Number(p.grossAmount), 0);
    if (Math.round((Number(claim?.netPayable ?? 0) - taken) * 100) > 0) return { state: "ready", at: null };
    if (portions.some((p) => p.transferStatus !== "PAID")) return { state: "moving", at: null };
    const last = portions.map((p) => p.transferPaidAt?.getTime() ?? 0).reduce((a, b) => Math.max(a, b), 0);
    return { state: "paid", at: last ? new Date(last) : null };
  }
  switch (ownerPayoutStage({ ...release, claimStatus: claim?.status ?? null })) {
    case "UNLOCKING": return { state: "opens", at: release.releaseAt };
    case "READY": return { state: "ready", at: null };
    case "WAITING":
    case "ON_HOLD": return { state: "hold", at: null };
    case "PROCESSING":
    case "SENDING":
    case "UNDER_REVIEW": return { state: "moving", at: null };
    case "PAID":
    case "SETTLED": return { state: "paid", at: null };
    default: return { state: "none", at: null };
  }
}
