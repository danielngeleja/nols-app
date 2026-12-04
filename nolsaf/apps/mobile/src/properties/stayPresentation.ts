import type { PublicPropertyDetail } from "./types";
import type { NormalizedRoom } from "./roomSpec";
import { priceWithCommission } from "../bookings/priceUtils";

const WHOLE_PLACE_TYPES = new Set(["VILLA", "APARTMENT", "CONDO", "BUNGALOW", "CABIN", "TOWNHOUSE", "HOUSE"]);

export function getStayBookingMode(detail: Pick<PublicPropertyDetail, "type" | "roomsSpec">): "ROOM" | "ENTIRE_UNIT" {
  const entries = Array.isArray(detail.roomsSpec) ? detail.roomsSpec : [];
  if (entries.some((entry) => entry.bookingMode === "ROOM")) return "ROOM";
  if (entries.some((entry) => entry.bookingMode === "ENTIRE_UNIT")) return "ENTIRE_UNIT";
  if (entries.length > 1) return "ROOM";
  return WHOLE_PLACE_TYPES.has(String(detail.type || "").toUpperCase().replace(/[\s-]+/g, "_")) ? "ENTIRE_UNIT" : "ROOM";
}

/**
 * How guests book this listing, matching web (lib/propertyBookingMode.ts):
 *  ROOM    by the room
 *  ENTIRE  the whole place, one booking
 *  UNITS   several separate units at one address; a booking takes whole units and the
 *          others stay available. Saved as ENTIRE_UNIT entries with unitStyle "UNIT".
 */
export type StayBookingStyle = "ROOM" | "ENTIRE" | "UNITS";

export function isSeparateUnitEntry(entry: { bookingMode?: string; unitStyle?: string | null } | null | undefined): boolean {
  return entry?.bookingMode === "ENTIRE_UNIT" && entry?.unitStyle === "UNIT";
}

export function getStayBookingStyle(detail: Pick<PublicPropertyDetail, "type" | "roomsSpec">): StayBookingStyle {
  const entries = Array.isArray(detail.roomsSpec) ? detail.roomsSpec : [];
  if (entries.some(isSeparateUnitEntry)) return "UNITS";
  return getStayBookingMode(detail) === "ENTIRE_UNIT" ? "ENTIRE" : "ROOM";
}

/** Total separate units across every unit type of a UNITS listing. */
export function countSeparateUnits(detail: Pick<PublicPropertyDetail, "roomsSpec">): number {
  const entries = Array.isArray(detail.roomsSpec) ? detail.roomsSpec : [];
  return entries.filter(isSeparateUnitEntry).reduce((sum, entry) => {
    const raw = entry as Record<string, unknown>;
    return sum + Math.max(0, Number(raw.roomsCount ?? entry.count ?? entry.quantity) || 0);
  }, 0);
}

export function selectedGuestCapacity(room: NormalizedRoom | null, units: number): number | null {
  if (!room?.maxGuestsPerUnit) return null;
  return room.maxGuestsPerUnit * Math.max(1, units);
}

export function occupancyPrice(room: NormalizedRoom | null, guests: number, units: number, commission: number) {
  const unitCount = Math.max(1, units);
  const maximumGuests = selectedGuestCapacity(room, unitCount);
  const includedGuests = room?.includedGuests;
  const extraGuestFee = room?.extraGuestFee;
  const hasExtraGuestRate = Boolean(
    includedGuests && extraGuestFee &&
    (maximumGuests == null || includedGuests * unitCount < maximumGuests)
  );
  const extraGuests = hasExtraGuestRate ? Math.max(0, guests - includedGuests! * unitCount) : 0;
  const grossExtraGuestFee = hasExtraGuestRate ? priceWithCommission(extraGuestFee!, commission) : 0;
  return { maximumGuests, includedGuests: hasExtraGuestRate ? includedGuests : null, extraGuests, grossExtraGuestFee };
}
