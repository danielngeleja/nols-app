import { barDay } from "../properties/stayBar";
import { eatDay, RIDE_STOPS } from "./ridePlan";
import { rideStage, type RideStage } from "./rideSearch";
import type { RideDetail, RideListItem } from "./types";

/** What the list and the details page both know about a ride. */
type RideLike = Pick<RideListItem, "status" | "scheduledDate"> & Pick<RideDetail, "driver" | "paymentStatus" | "arrivalType">;

const HOUR = 3_600_000;
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" });

export const rideAt = (ride: Pick<RideListItem, "scheduledDate">) => (ride.scheduledDate ? Date.parse(ride.scheduledDate) : NaN);
export const onTheWay = (ride: Pick<RideListItem, "status">) => /^IN_PROGRESS$/i.test(ride.status || "");
export const listStage = (ride: RideLike, now = Date.now()): RideStage => rideStage(ride, now);

/**
 * Still ahead, or happening. The pickup time passing does not end a ride: the
 * driver may be a little late, or the guest is already on the road.
 */
export function rideIsComing(ride: RideLike, now = Date.now()): boolean {
  const stage = listStage(ride, now);
  const at = rideAt(ride);
  if (stage === "over" || Number.isNaN(at)) return false;
  if (at >= now) return true;
  if (stage === "unpaid") return false;
  return now - at < (onTheWay(ride) ? 24 : 6) * HOUR;
}

/** Coming rides from the nearest on, then the rest from the newest back. */
export function splitRides(rides: RideListItem[], now = Date.now()): { coming: RideListItem[]; past: RideListItem[] } {
  const coming = rides.filter((ride) => rideIsComing(ride, now)).sort((a, b) => rideAt(a) - rideAt(b));
  const past = rides.filter((ride) => !rideIsComing(ride, now)).sort((a, b) => (rideAt(b) || 0) - (rideAt(a) || 0));
  return { coming, past };
}

export type RideEnd = { kind: "done" | "cancelled" | "unpaid" | "passed"; words: string };

/** How a past ride ended. When nobody closed it, only that its time has passed is known. */
export function rideEnd(ride: Pick<RideListItem, "status">): RideEnd {
  const status = String(ride.status || "").toUpperCase();
  if (status === "COMPLETED") return { kind: "done", words: "Completed" };
  if (status.startsWith("CANCEL")) return { kind: "cancelled", words: "Cancelled" };
  if (status === "PAYMENT_PENDING") return { kind: "unpaid", words: "Not paid" };
  return { kind: "passed", words: "Time passed" };
}

const people = (count: number) => (count === 1 ? "1 person" : `${count} people`);
const WAYS: Record<string, { name: string; comes: string }> = {
  FLIGHT: { name: "Flight", comes: "lands" }, BUS: { name: "Bus", comes: "arrives" },
  TRAIN: { name: "Train", comes: "arrives" }, FERRY: { name: "Ferry", comes: "arrives" }
};

export type RideFact = { kind: "car" | "arrival" | "meet" | "trip"; words: string };

/** What was asked for, each as one short sentence, only the parts that were filled in. */
export function rideFacts(ride: Pick<RideDetail, "vehicleType" | "numberOfPassengers" | "arrivalType" | "arrivalNumber" | "transportCompany" | "arrivalTime" | "pickupLocation" | "pickupTime" | "dropoffTime" | "status">): RideFact[] {
  const facts: RideFact[] = [];
  const type = String(ride.vehicleType || "").trim().toUpperCase();
  const car = RIDE_STOPS.find((stop) => stop.type === type)?.name ?? "";
  const load = [car, ride.numberOfPassengers ? people(ride.numberOfPassengers) : ""].filter(Boolean).join(", ");
  if (load) facts.push({ kind: "car", words: load });
  const way = WAYS[String(ride.arrivalType || "").toUpperCase()];
  if (way) {
    const lands = rideTime(ride.arrivalTime);
    const name = [way.name, ride.arrivalNumber].filter(Boolean).join(" ") + (ride.transportCompany ? ` with ${ride.transportCompany}` : "");
    facts.push({ kind: "arrival", words: lands ? `${name}, ${way.comes} at ${lands}` : name });
  }
  if (ride.pickupLocation) facts.push({ kind: "meet", words: `Meet at ${ride.pickupLocation}` });
  if (/^COMPLETED$/i.test(ride.status || "")) {
    const [from, to] = [rideTime(ride.pickupTime), rideTime(ride.dropoffTime)];
    if (from && to) facts.push({ kind: "trip", words: `Picked up at ${from}, arrived at ${to}` });
  }
  return facts;
}

/** "Sun 15 Nov, 19:54 EAT" */
export function rideWhen(at: number): string {
  return Number.isNaN(at) ? "Time not set" : `${barDay(eatDay(at))}, ${time.format(at)} EAT`;
}

/** How far away a pickup is, counted in Tanzanian days. */
export function rideUntil(at: number, now = Date.now()): string {
  if (at <= now) return "Now";
  const days = Math.round((Date.parse(eatDay(at)) - Date.parse(eatDay(now))) / (24 * HOUR));
  if (days > 1) return `In ${days} days`;
  if (days === 1 && at - now >= 6 * HOUR) return "Tomorrow";
  const minutes = Math.max(1, Math.round((at - now) / 60_000));
  return minutes < 60 ? `In ${minutes} min` : `In ${Math.round(minutes / 60)} h`;
}

/** Only the time of a moment, in Tanzania: "19:54". */
export function rideTime(iso: string | null | undefined): string {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(at) ? "" : time.format(at);
}

/** The month a past ride belongs to, in Tanzania: "November 2026". */
export function rideMonth(at: number): string {
  return Number.isNaN(at) ? "" : new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }).format(at);
}

/** A phone number the way WhatsApp links want it: 0712... becomes 255712... */
export function whatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "").replace(/^00/, "");
  return digits.length === 10 && digits.startsWith("0") ? `255${digits.slice(1)}` : digits;
}
