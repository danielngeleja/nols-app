// Where a ride stands for its guest. The day decides as well as the status: an old
// ride nobody closed must not read as if a driver were still being looked for.

import { day, dayOf } from "./travel";

export type RideStage = "unpaid" | "finding" | "coming" | "moving" | "arrived" | "cancelled" | "expired";

export function rideStage(ride: { status: string; scheduledDate: string; pickupTime?: string | null; paymentStatus?: string | null; driver?: unknown }, now = Date.now()): RideStage {
  const status = ride.status.toUpperCase();
  if (status === "COMPLETED") return "arrived";
  if (/CANCEL|REFUND|REJECT/.test(status)) return "cancelled";
  if (status === "IN_PROGRESS") return "moving";
  if (status === "EXPIRED" || dayOf(ride.pickupTime || ride.scheduledDate) < dayOf(now)) return "expired";
  if (ride.driver) return "coming";
  return ride.paymentStatus === "PAID" ? "finding" : "unpaid";
}

export const human = (v?: string | null) => String(v || "").replace(/[-_]+/g, " ").trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
export const clock = (at: string) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" });
/** How far off a day is, in the guest's words. */
export const when = (at: string, now = Date.now()) => { const days = dayOf(at) - dayOf(now); return days === 0 ? "Today" : days === 1 ? "Tomorrow" : days > 1 && days < 15 ? `In ${days} days` : day(at); };
const isPin = (text: string) => /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(text);
/** A pin dropped on the map is saved as two numbers, which tell a guest nothing. */
export const place = (text?: string | null) => (!text ? "Not given" : isPin(text) ? "The spot pinned on the map" : text);
