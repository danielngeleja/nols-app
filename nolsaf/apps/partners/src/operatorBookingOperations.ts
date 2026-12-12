import { apiRequest } from "@nolsaf/native-ui";
import type { OperatorTour } from "./operatorHome";

export type ActivityDay = { day: number; label: string; title?: string; description?: string; items: { id: string; label: string; timeLabel?: string }[] };
export type WorkBooking = Omit<OperatorTour, "requester"> & { bookingCode?: string; paymentStatus?: string; endDate?: string | null; completedAt?: string | null; createdAt?: string; updatedAt?: string; paidAt?: string | null; pickupValidatedAt?: string | null; payoutStatus?: string; payoutPaidAt?: string | null; currency?: string; operatorPayoutAmount?: number | null; amountPaid?: number | null; activityPlan?: ActivityDay[]; activityChecks?: Record<string, string>; checklistLocked?: boolean; checklistLockedAt?: string | null; metadata?: Record<string, any>; packageSnapshot?: Record<string, any>; requester?: { fullName?: string | null; phone?: string | null; email?: string | null; nationality?: string | null; travelerCount?: number | null }; issueSummary?: { open: number }; description?: string | null };
export type WorkStage = "upcoming" | "live" | "review" | "completed" | "cancelled" | "other";
export function workStage(booking: WorkBooking): WorkStage {
  const status = String(booking.status || "").toUpperCase();
  if (["CANCELED", "CANCELLED", "REFUNDED", "EXPIRED", "REJECTED"].includes(status)) return "cancelled";
  if (status === "OPERATOR_COMPLETED") return "review";
  if (["COMPLETED", "DONE", "FINISHED", "CHECKED_OUT"].includes(status)) return "completed";
  if (booking.checklistLocked || booking.metadata?.activityProgress?.lockedAt) return "review";
  if (booking.pickupValidatedAt || booking.metadata?.pickupValidation?.validated || ["IN_PROGRESS", "CHECKED_IN", "ACTIVE", "ONGOING"].includes(status)) return "live";
  if (["PENDING", "PAID", "NEW", "CONFIRMED", "PENDING_CHECKIN", "AWAITING_CONFIRMATION", "BOOKED"].includes(status)) return "upcoming";
  return "other";
}
export const workStageLabels: Record<WorkStage, string> = { upcoming: "Before pickup", live: "On tour", review: "Awaiting final completion", completed: "Completed", cancelled: "Cancelled / closed", other: "Review status" };
export function activityChecks(booking: WorkBooking): Record<string, string> {
  const raw = booking.metadata?.activityProgress?.checks ?? booking.activityChecks ?? booking.metadata?.activityChecks ?? {};
  return Object.fromEntries(Object.entries(raw).flatMap(([id, value]) => { const at = typeof value === "string" ? value : (value as any)?.checkedAt; return typeof at === "string" && Number.isFinite(Date.parse(at)) ? [[id, at]] : []; }));
}
export function bookingPlan(booking: WorkBooking): ActivityDay[] {
  if (!Array.isArray(booking.activityPlan)) return [];
  const ids = new Set<string>();
  for (const day of booking.activityPlan) {
    if (!day || !Number.isFinite(day.day) || !Array.isArray(day.items)) return [];
    for (const item of day.items) {
      if (!item || typeof item.id !== "string" || !item.id || typeof item.label !== "string" || !item.label || ids.has(item.id)) return [];
      ids.add(item.id);
    }
  }
  return booking.activityPlan;
}
function path(reference: string) { if (!/^tr_[A-Za-z0-9_-]{22}$/.test(reference)) throw new Error("Refresh the booking list to get a valid booking link."); return `/api/agent/tour-bookings/${encodeURIComponent(reference)}`; }
export async function fetchWorkBooking(token: string, reference: string): Promise<WorkBooking> {
  const r = await apiRequest<{ ok: boolean; item: WorkBooking }>(path(reference), { token });
  if (r?.ok !== true || r.item?.ref !== reference || !Number.isSafeInteger(r.item.id) || !r.item.status) throw new Error("Booking details could not be verified. Refresh to retry.");
  return r.item;
}
export async function updateBookingActivity(token: string, reference: string, activityId: string, checked: boolean) {
  const before = await fetchWorkBooking(token, reference);
  const stage = workStage(before), plan = bookingPlan(before).flatMap(day => day.items);
  if (!["upcoming", "live", "other"].includes(stage) || !plan.some(item => item.id === activityId)) throw new Error("This checklist is locked or the itinerary changed. Refresh this booking.");
  if (Boolean(activityChecks(before)[activityId]) !== checked) {
    const r = await apiRequest<{ ok: boolean }>(`${path(reference)}/activity-checks`, { token, method: "POST", body: { activityId, checked, totalActivities: plan.length } });
    if (r?.ok !== true) throw new Error("Activity update could not be confirmed. Refresh before trying again.");
  }
  const after = await fetchWorkBooking(token, reference);
  if (Boolean(activityChecks(after)[activityId]) !== checked) throw new Error("The saved activity could not be confirmed. Refresh before trying again.");
  return after;
}
export async function validateBookingPickup(token: string, reference: string, codeSuffix: string) {
  if (!/^[A-Z0-9]{6}$/.test(codeSuffix)) throw new Error("Enter the last six characters from the guest’s booking code.");
  const before = await fetchWorkBooking(token, reference);
  if (["review", "completed", "cancelled"].includes(workStage(before))) throw new Error("Pickup validation is closed for this booking.");
  if (!before.metadata?.pickupValidation?.validated) {
    const r = await apiRequest<{ ok: boolean }>(`${path(reference)}/validate-pickup`, { token, method: "POST", body: { codeSuffix } });
    if (r?.ok !== true) throw new Error("Pickup could not be confirmed. Refresh before trying again.");
  }
  const after = await fetchWorkBooking(token, reference);
  if (after.metadata?.pickupValidation?.validated !== true) throw new Error("Pickup confirmation was not returned. Refresh this booking.");
  return after;
}
export type BookingCase = { id: number; title: string; description: string; type: string; status: string; operatorReceiptStatus?: string; resolution?: string | null; financialRecords?: { id: number; kind: string; status: string; currency: string; amount: number; offsetApplied?: number; outstanding?: number; reference?: string | null; updatedAt?: string }[]; events?: { id: number; type: string; message?: string; data?: Record<string, any>; createdAt: string }[] };
export async function fetchBookingCases(token: string, reference: string) {
  const r = await apiRequest<{ ok: boolean; cases: BookingCase[] }>(`${path(reference)}/cases`, { token });
  if (r?.ok !== true || !Array.isArray(r.cases)) throw new Error("Guest cases could not be loaded.");
  return r.cases;
}
export async function respondBookingCase(token: string, reference: string, caseId: number, action: string, message: string) {
  if (!Number.isSafeInteger(caseId) || !["ACKNOWLEDGE", "ESCALATE", "RESOLVE", "REJECT"].includes(action) || !message.trim()) throw new Error("Add a response before updating the case.");
  const r = await apiRequest<{ ok: boolean }>(`${path(reference)}/cases/${caseId}/action`, { token, method: "POST", body: { action, message: message.trim() } });
  if (r?.ok !== true) throw new Error("Case update could not be confirmed. Refresh before trying again.");
  return fetchBookingCases(token, reference);
}
export const ratingFields = [ ["taskQuality", "Service delivery"], ["punctuality", "Punctuality"], ["attentionToDetail", "Attention to detail"], ["communication", "Communication"], ["professionalism", "Professionalism"] ] as const;
export async function saveBookingRating(token: string, reference: string, ratings: Record<string, number>, comment: string) {
  if (ratingFields.some(([key]) => !Number.isInteger(ratings[key]) || ratings[key] < 1 || ratings[key] > 5)) throw new Error("Rate each area from one to five.");
  const body = Object.fromEntries(ratingFields.map(([key]) => [key, ratings[key]]));
  const r = await apiRequest<{ ok: boolean }>(`${path(reference)}/completion-rating`, { token, method: "POST", body: { ...body, comment: comment.trim() } });
  if (r?.ok !== true) throw new Error("Review could not be confirmed. Refresh before trying again.");
  const after = await fetchWorkBooking(token, reference);
  if (ratingFields.some(([key]) => after.metadata?.agentCompletionRating?.[key] !== ratings[key])) throw new Error("Review readback did not match. Refresh before trying again.");
  return after;
}
