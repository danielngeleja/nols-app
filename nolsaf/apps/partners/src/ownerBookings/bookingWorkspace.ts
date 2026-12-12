import { fetchOwnerBookingsForLane } from "./api";
import type { OwnerBooking, OwnerBookingLane } from "./types";
export const bookingLanes: OwnerBookingLane[] = ["recent", "checkedIn", "checkoutDue", "checkedOut", "all"];
export async function loadBookingWorkspace(token: string | null) {
  const responses = await Promise.allSettled(bookingLanes.map(lane => fetchOwnerBookingsForLane(lane, { token })));
  const lanes = {} as Record<OwnerBookingLane, OwnerBooking[] | null>;
  const errors: Partial<Record<OwnerBookingLane, string>> = {};
  responses.forEach((response, index) => {
    const lane = bookingLanes[index];
    lanes[lane] = response.status === "fulfilled" ? response.value : null;
    if (response.status === "rejected") errors[lane] = response.reason instanceof Error ? response.reason.message : "Bookings could not be loaded.";
  });
  return { lanes, errors };
}
/** Preserve a real zero; never label the gross booking amount as owner earnings. */
export function recordedOwnerAmount(booking: OwnerBooking): number | null {
  if (booking.ownerBaseAmount == null || String(booking.ownerBaseAmount).trim() === "") return null;
  const amount = Number(String(booking.ownerBaseAmount).replace(/,/g, ""));
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}
export function bookingStayLabel(value: string | null | undefined) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Not recorded";
  return new Date(value).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", year: "2-digit" });
}
export function bookingStatusLabel(status: string) {
  const labels: Record<string, string> = { CONFIRMED: "Confirmed", PENDING_CHECKIN: "Awaiting arrival", CHECKED_IN: "In house", CHECKED_OUT: "Checked out", CANCELLED: "Cancelled", CANCELED: "Cancelled" };
  return labels[status] || status.replace(/_/g, " ").toLowerCase();
}
