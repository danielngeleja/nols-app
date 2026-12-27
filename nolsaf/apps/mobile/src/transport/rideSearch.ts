import type { RideDetail, RideListItem } from "./types";

const DAY = 86_400_000;

function dayStart(value: string | Date) {
  const day = new Date(value);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

/**
 * The ride that brings the traveller to this stay, if any: same property, not cancelled,
 * scheduled from two days before check-in up to check-out. Covers a ride added while
 * booking (saved with the stay) and one added later.
 */
export function rideFor(stay: { propertyId?: number | null; checkIn?: string | null; checkOut?: string | null }, rides: RideListItem[]): RideListItem | null {
  if (!stay.propertyId || !stay.checkIn) return null;
  const from = dayStart(stay.checkIn) - 2 * DAY;
  const to = dayStart(stay.checkOut || stay.checkIn);
  return rides.find((ride) => {
    if (ride.property?.id !== stay.propertyId || !ride.scheduledDate || /CANCEL/i.test(ride.status || "")) return false;
    const at = dayStart(ride.scheduledDate);
    return at >= from && at <= to;
  }) || null;
}

/** A payment asked for a moment ago may still arrive, so nobody is told to pay twice. */
export function rideTryIsFresh(payment: { lastTry: string | null; triedAt: string | null }, now = Date.now()): boolean {
  const at = payment.lastTry === "PENDING" && payment.triedAt ? Date.parse(payment.triedAt) : NaN;
  return Number.isFinite(at) && now - at < 5 * 60_000;
}

/**
 * unpaid: nobody is asked before the payment. looking: drivers are being asked now.
 * team: NoLSAF is choosing. late: the pickup time passed without a driver.
 */
export type RideStage = "over" | "driver" | "unpaid" | "team" | "looking" | "planned" | "late";

type RideFacts = Pick<RideDetail, "status" | "driver" | "paymentStatus" | "scheduledDate" | "arrivalType">;

/** Drivers are asked for rides this close, so a planned ride starts looking then too. */
const LOOKS_BEFORE = 20 * 60 * 1000;

export function rideStage(ride: RideFacts, now = Date.now()): RideStage {
  const status = String(ride.status || "").toUpperCase();
  if (/COMPLETED|EXPIRED|CANCEL/.test(status)) return "over";
  if (ride.driver) return "driver";
  if (status === "PENDING_ADMIN_ASSIGNMENT") return "team";
  if (status === "PAYMENT_PENDING" || /^(UNPAID|PENDING)$/i.test(ride.paymentStatus || "")) return "unpaid";
  const at = ride.scheduledDate ? Date.parse(ride.scheduledDate) : NaN;
  if (Number.isFinite(at) && at < now) return "late";
  return Number.isFinite(at) && at - now > LOOKS_BEFORE ? "planned" : "looking";
}

/** Only a ride that can change in the next minutes is asked about again. */
export const rideMoves = (stage: RideStage) => stage === "looking" || stage === "team";

export function rideWords(stage: RideStage, arriving: boolean): { title: string; line: string } {
  if (stage === "driver") return arriving
    ? { title: "Your driver is booked", line: "They wait for you where you arrive." }
    : { title: "Your driver is coming", line: "Wait where we pick you up." };
  if (stage === "team") return { title: "Our team is choosing your driver", line: "The name and number show here as soon as it is done." };
  if (stage === "unpaid") return { title: "This ride is not paid yet", line: "We look for a driver as soon as it is paid." };
  if (stage === "planned") return { title: "Your ride is booked", line: "Your driver's name and number show here before you arrive." };
  if (stage === "late") return { title: "No driver yet", line: "The pickup time has passed. Please contact NoLSAF so we can help you." };
  if (stage === "over") return { title: "Driver", line: "No driver was assigned to this ride." };
  return { title: "Looking for your driver", line: "We are asking drivers near you. After 10 minutes without an answer, our team takes over." };
}
