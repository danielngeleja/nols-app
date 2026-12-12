import { apiRequest } from "@nolsaf/native-ui";
import { fetchBookingCases, type BookingCase } from "./operatorBookingOperations";

export type CaseBooking = { id: number; ref: string; title: string; bookingCode?: string; guestName?: string | null; status: string; payoutStatus?: string | null; currency?: string; startDate?: string | null };
export type InboxCase = BookingCase & { booking: CaseBooking };
export const costKinds = [["NON_REFUNDABLE_COMPONENT", "Non-refundable cost"], ["CONSUMED_SERVICE", "Consumed service"], ["RECOVERY_COST", "Recovery cost"], ["SUPPLIER_COMMITTED", "Paid to supplier"]] as const;
export type CaseCost = { kind: string; description: string; amount: number; evidenceUrl: string; disclosedBeforePayment: boolean };
export const closedCase = (status: string) => ["WITHDRAWN", "CLOSED", "RESOLVED", "REJECTED"].includes(status);
export function reconciliationCase(item: InboxCase) { return item.status === "REJECTED" && (["CANCELED", "CANCELLED", "REFUNDED"].includes(item.booking.status) || item.booking.payoutStatus === "HELD"); }
export function caseBucket(item: InboxCase) {
  if (reconciliationCase(item)) return "reconciliation";
  if (item.status === "APPROVED") return "refund";
  if (item.operatorReceiptStatus === "AWAITING_RECEIPT") return "attention";
  if (closedCase(item.status)) return "closed";
  if (["ACKNOWLEDGED", "ESCALATED", "UNDER_REVIEW"].includes(item.status)) return "review";
  return "attention";
}
export function caseInstruction(item: InboxCase) {
  const bucket = caseBucket(item);
  return bucket === "reconciliation" ? "NoLSAF must reconcile the case, booking and payout records." : bucket === "attention" ? item.operatorReceiptStatus === "AWAITING_RECEIPT" ? "Open and acknowledge receipt. Add your operational response." : "Review the request and send your response." : bucket === "review" ? "Follow NoLSAF review; provide requested evidence." : bucket === "refund" ? "Refund approved. Track settlement and recovery records." : "Closed record. Review the decision and shared history.";
}
export async function fetchOperatorCases(token: string): Promise<InboxCase[]> {
  const result = await apiRequest<{ ok: boolean; cases: InboxCase[] }>("/api/agent/tour-cases", { token });
  if (!result?.ok || !Array.isArray(result.cases) || result.cases.some(row => !Number.isSafeInteger(row.id) || !row.status || !row.type || !/^tr_[A-Za-z0-9_-]{22}$/.test(row.booking?.ref || "")) || new Set(result.cases.map(row => row.id)).size !== result.cases.length) throw new Error("The case inbox could not be verified. Refresh to retry.");
  return result.cases;
}
export function caseCostProblem(cost: CaseCost) {
  let hosted = false;
  try { const url = new URL(cost.evidenceUrl); hosted = url.protocol === "https:" && url.hostname === "res.cloudinary.com"; } catch {}
  if (!costKinds.some(([kind]) => kind === cost.kind) || !cost.description.trim() || cost.description.trim().length > 300) return "Add a cost type and description (up to 300 characters).";
  if (!Number.isFinite(cost.amount) || cost.amount <= 0 || Math.abs(cost.amount * 100 - Math.round(cost.amount * 100)) > 0.00001) return "Enter a positive amount with up to two decimal places.";
  if (!hosted) return "Upload a PDF, JPG or PNG receipt before submitting.";
  return null;
}
export async function submitCaseCost(token: string, reference: string, caseId: number, cost: CaseCost, message: string) {
  const problem = caseCostProblem(cost); if (problem) throw new Error(problem);
  const current = await fetchBookingCases(token, reference), report = current.find(row => row.id === caseId);
  if (!report || closedCase(report.status) || report.status === "APPROVED" || !["CANCELLATION", "REFUND"].includes(report.type)) throw new Error("This case no longer accepts cost evidence. Refresh its record.");
  if (report.operatorReceiptStatus !== "RECEIVED") throw new Error("Acknowledge receipt before submitting supplier evidence.");
  const item = { ...cost, description: cost.description.trim() };
  const alreadySaved = report.events?.some(event => event.type === "OPERATOR_COST_EVIDENCE" && Array.isArray(event.data?.items) && event.data.items.some((row: CaseCost) => row.kind === item.kind && row.description === item.description && Number(row.amount) === item.amount && row.evidenceUrl === item.evidenceUrl && row.disclosedBeforePayment === item.disclosedBeforePayment));
  if (alreadySaved) return current;
  const saved = await apiRequest<{ ok: boolean }>(`/api/agent/tour-bookings/${encodeURIComponent(reference)}/cases/${caseId}/cost-evidence`, { token, method: "POST", body: { items: [item], message: message.trim().slice(0, 1000) || "Operator submitted documented supplier cost." } });
  if (!saved?.ok) throw new Error("Evidence submission could not be confirmed. Reload the case before retrying.");
  const after = await fetchBookingCases(token, reference);
  if (!after.find(row => row.id === caseId)?.events?.some(event => event.type === "OPERATOR_COST_EVIDENCE" && Array.isArray(event.data?.items) && event.data.items.some((row: CaseCost) => row.evidenceUrl === item.evidenceUrl && row.description === item.description && Number(row.amount) === item.amount))) throw new Error("Evidence readback could not be confirmed. Reload before retrying.");
  return after;
}

export type CasePage = { ok: boolean; cases: InboxCase[]; page: number; pageSize: number; total: number; hasMore: boolean; counts: Record<string, number> };
export async function fetchOperatorCasePage(token: string, page: number, view: string, query: string): Promise<CasePage> {
  const result = await apiRequest<CasePage>(`/api/agent/tour-cases?page=${page}&pageSize=25&view=${encodeURIComponent(view)}&q=${encodeURIComponent(query)}`, { token });
  if (!result?.ok || result.page !== page || result.pageSize !== 25 || !Number.isSafeInteger(result.total) || result.total < 0 || typeof result.hasMore !== "boolean" || !result.counts || ["all","attention","review","refund","reconciliation","closed"].some(key => !Number.isSafeInteger(result.counts[key]) || result.counts[key] < 0) || !Array.isArray(result.cases) || result.cases.some(row => !Number.isSafeInteger(row.id) || !row.status || !/^tr_[A-Za-z0-9_-]{22}$/.test(row.booking?.ref || ""))) throw new Error("The case page could not be verified. Refresh to retry.");
  return result;
}
