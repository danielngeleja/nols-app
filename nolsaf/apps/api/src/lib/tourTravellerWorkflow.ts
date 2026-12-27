import { resubmitCorrections } from "./tourDocumentReview.js";
import { randomUUID } from "node:crypto";
import { customerRecordReference } from "./customerBookingReference.js";
import { createUserNotification, publishUserNotification } from "./notifications.js";

export function travellerFeedbackTarget(booking: { id: number; bookingCode?: string | null }, memberId?: string) {
  const ref = customerRecordReference("tour", booking.id);
  return { tourBookingId: booking.id, tourBookingRef: ref, bookingCode: booking.bookingCode || "", ...(memberId ? { memberId } : {}), link: `/account/tour-packages/${ref}`, action: { screen: "TravellerGroups", params: { tourBookingRef: ref, ...(memberId ? { memberId } : {}) } } };
}
export function permitHistory(member: any, status: string, note: string | null, agentId: number | null, at: string) {
  return [...(Array.isArray(member.permitHistory) ? member.permitHistory : []), { id: randomUUID(), status, note, at, byAgentId: agentId }].slice(-50);
}
export function resetChangedTravellerPermit(existing: Record<string, any>, updated: Record<string, any>, at: string) {
  const fields = ["fullName", "nationality", "dateOfBirth", "documentType", "documentNumber", "documentExpiry", "documentUrl", "documents"];
  const changed = fields.some(key => JSON.stringify(existing[key] ?? null) !== JSON.stringify(updated[key] ?? null));
  if (!changed) return updated;
  if (!existing.permitStatus && !existing.documentConcerns?.length) return updated;
  const note = "Traveller details changed. The operator needs to review the updated documents.";
  return { ...updated, permitStatus: "NOT_STARTED", permitNote: note, permitUpdatedAt: at, permitUpdatedByAgentId: null, permitHistory: permitHistory(existing, "NOT_STARTED", note, null, at), documentConcerns: resubmitCorrections(existing, at) };
}
/** Save the roster and its inbox update together; do not overwrite concurrent permit edits. */
export async function saveTravellerRoster(db: any, booking: { id: number; operatorAgentId?: number | null; bookingCode?: string | null; paymentStatus?: string; paidAt?: Date | null; updatedAt: Date }, customerId: number, metadata: any, memberId: string, change: "ADDED" | "UPDATED" | "REMOVED", targetKind: "member" | "document" = "member") {
  const notification = await db.$transaction(async (tx: any) => {
    const saved = await tx.tourBooking.updateMany({ where: { id: booking.id, customerId, updatedAt: booking.updatedAt }, data: { metadata } });
    if (saved.count !== 1) throw Object.assign(new Error("This booking changed. Reload the traveller group before saving."), { status: 409 });
    if (booking.paymentStatus !== "PAID" && !booking.paidAt) return null;
    const agent = booking.operatorAgentId ? await tx.agent.findUnique({ where: { id: booking.operatorAgentId }, select: { userId: true } }) : null;
    if (!agent?.userId) return null;
    const ref = customerRecordReference("tour", booking.id);
    return createUserNotification(tx, agent.userId, "agent_traveller_roster_updated", { tourBookingId: booking.id, tourBookingRef: ref, bookingCode: booking.bookingCode || "", ...(targetKind === "member" ? { memberId } : { documentId: memberId }), change, link: `/account/agent/tour-bookings/${ref}`, section: "travellers" });
  });
  if (notification) publishUserNotification(notification, "agent_traveller_roster_updated");
}
