import { prisma } from "@nolsaf/prisma";
import { isOwnerInvoiceReference, matchesOwnerInvoiceReference } from "./customerBookingReference.js";

/**
 * Turns the reference in an owner's page address (iv_...) into the invoice id.
 * Only this owner's own invoices are searched. A plain number is still accepted
 * for the phone app and older links; the caller checks the owner again.
 */
export async function resolveOwnedInvoiceId(ownerId: number, identifier: unknown, prefix?: string): Promise<number | null> {
  const raw = String(identifier ?? "").trim();
  const numericId = Number(raw);
  if (/^\d+$/.test(raw) && Number.isSafeInteger(numericId) && numericId > 0) return numericId;
  if (!isOwnerInvoiceReference(raw)) return null;

  const candidates = await prisma.invoice.findMany({
    where: { ownerId, ...(prefix ? { invoiceNumber: { startsWith: prefix } } : {}) },
    select: { id: true },
  });
  return candidates.find((candidate) => matchesOwnerInvoiceReference(raw, candidate.id))?.id ?? null;
}
