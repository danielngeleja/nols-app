/**
 * Closing a refund owed to a tenant (payoutStatus REFUND_DUE -> REFUNDED).
 * The money goes back through the card provider by hand; this records that it
 * was sent, once, for the exact amount owed, under a reference used only once.
 */
import { refundDueOf } from "./revenueFigures.js";
import { TenancyError } from "./tenancyService.js";

export async function completeRefund(tx: any, tenancy: any, adminId: number, input: { amount: number; reference: string }) {
  if (tenancy.payoutStatus !== "REFUND_DUE") throw new TenancyError("There is no refund owed on this tenancy.", 409);
  const due = refundDueOf(tenancy);
  if (!(due > 0) || Math.round(due * 100) !== Math.round(input.amount * 100)) throw new TenancyError("The refund amount changed. Refresh and check it again.", 409);

  const transfer = await tx.disbursement.findFirst({ where: { sourceType: "TENANCY", sourceId: tenancy.id, status: { not: "FAILED" } }, select: { id: true } });
  if (transfer) throw new TenancyError("The landlord has a transfer for this tenancy. Check it in Disbursements before refunding the tenant.", 409);
  const used = await tx.tenancyEvent.findFirst({ where: { type: "REFUND_COMPLETED", data: { path: "$.reference", equals: input.reference } }, select: { id: true } });
  if (used) throw new TenancyError("That refund reference is already recorded.", 409);

  const closed = await tx.tenancy.updateMany({
    where: { id: tenancy.id, version: tenancy.version, payoutStatus: "REFUND_DUE" },
    data: { payoutStatus: "REFUNDED", version: { increment: 1 } },
  });
  if (closed.count !== 1) throw new TenancyError("This changed a moment ago. Refresh and try again.", 409);
  await tx.tenancyEvent.create({ data: {
    tenancyId: tenancy.id, actorId: adminId, actorRole: "ADMIN", type: "REFUND_COMPLETED",
    data: { amount: due, currency: tenancy.currency, reference: input.reference },
  } });
}
