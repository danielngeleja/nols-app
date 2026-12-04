/**
 * How a stay is sold, for the words guests and owners read on emails, PDFs and SMS.
 * Mirrors web lib/propertyBookingMode.ts and the mobile stayPresentation helpers:
 *
 *  ROOM    by the room (hotels, lodges, guest houses)
 *  ENTIRE  the whole place, one booking
 *  UNITS   several separate units at one address; a booking takes whole units.
 *          Saved as roomsSpec entries with bookingMode "ENTIRE_UNIT" and unitStyle "UNIT".
 *
 * Wording only: prices and availability never read this.
 */
export type StayBookingStyle = "ROOM" | "ENTIRE" | "UNITS";

function specEntries(roomsSpec: unknown): any[] {
  let spec = roomsSpec;
  if (typeof spec === "string") {
    try {
      spec = JSON.parse(spec);
    } catch {
      return [];
    }
  }
  if (Array.isArray(spec)) return spec;
  if (spec && typeof spec === "object" && Array.isArray((spec as any).rooms)) return (spec as any).rooms;
  return [];
}

export function stayBookingStyle(roomsSpec: unknown): StayBookingStyle {
  const entries = specEntries(roomsSpec);
  if (entries.some((e) => e?.bookingMode === "ENTIRE_UNIT" && e?.unitStyle === "UNIT")) return "UNITS";
  if (entries.some((e) => e?.bookingMode === "ROOM")) return "ROOM";
  if (entries.some((e) => e?.bookingMode === "ENTIRE_UNIT")) return "ENTIRE";
  return "ROOM";
}

/** "room" | "unit" | "place": the thing the guest is staying in. */
export function staySpaceWord(style: StayBookingStyle | null | undefined): "room" | "unit" | "place" {
  return style === "UNITS" ? "unit" : style === "ENTIRE" ? "place" : "room";
}

/** The detail row for how much was booked: ["Rooms", "2"], ["Units", "2 whole units"], ["Stay", "Entire place"]. */
export function stayCountRow(style: StayBookingStyle | null | undefined, qty: number | null | undefined): [string, string] {
  const n = Math.max(1, Math.round(Number(qty) || 1));
  if (style === "ENTIRE") return ["Stay", "Entire place"];
  if (style === "UNITS") return ["Units", `${n} whole ${n === 1 ? "unit" : "units"}`];
  return ["Rooms", String(n)];
}
