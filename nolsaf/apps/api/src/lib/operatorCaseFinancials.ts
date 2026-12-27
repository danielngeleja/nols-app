type FinancialRow = { id: number; tourBookingId: number; kind: string; status: string; currency: string; amount: unknown; reference: string | null; metadata: unknown; updatedAt: Date };
type Db = { tourFinancialTransaction: { findMany: (args: any) => Promise<FinancialRow[]> } };
/** Called only after booking ownership and delivered case visibility are checked. */
export async function loadOperatorCaseFinancials(db: Db, bookingId: number, caseIds: number[]) {
  const allowed = new Set(caseIds);
  if (!Number.isSafeInteger(bookingId) || bookingId <= 0 || caseIds.some(id => !Number.isSafeInteger(id) || id <= 0)) throw new Error("Invalid case financial scope");
  if (!allowed.size) return new Map<number, ReturnType<typeof projectCaseFinancial>[]>();
  const rows = await db.tourFinancialTransaction.findMany({ where: { tourBookingId: bookingId, kind: { in: ["REFUND", "PAYOUT_RECOVERY"] } }, select: { id: true, tourBookingId: true, kind: true, status: true, currency: true, amount: true, reference: true, metadata: true, updatedAt: true }, orderBy: { createdAt: "desc" } });
  const result = new Map<number, ReturnType<typeof projectCaseFinancial>[]>();
  for (const row of rows) {
    const meta = row.metadata as Record<string, unknown> | null;
    const caseId = Number(meta?.caseId);
    if (row.tourBookingId !== bookingId || !allowed.has(caseId) || !["REFUND", "PAYOUT_RECOVERY"].includes(row.kind)) continue;
    result.set(caseId, [...(result.get(caseId) || []), projectCaseFinancial(row)]);
  }
  return result;
}
export function projectCaseFinancial(row: FinancialRow) {
  const meta = row.metadata as Record<string, unknown> | null;
  const amount = Number(row.amount), rawOffset = Number(meta?.offsetApplied ?? 0);
  if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(rawOffset) || rawOffset < 0) throw new Error("Invalid case financial amount");
  const recovery = row.kind === "PAYOUT_RECOVERY", offsetApplied = Math.min(amount, rawOffset);
  return { id: row.id, kind: row.kind, status: row.status, currency: row.currency, amount, reference: row.reference, updatedAt: row.updatedAt.toISOString(), ...(recovery ? { offsetApplied, outstanding: row.status === "RECOVERED" ? 0 : Math.max(0, Math.round((amount - offsetApplied) * 100) / 100) } : {}) };
}
