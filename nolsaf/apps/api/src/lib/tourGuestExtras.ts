import { z } from "zod";
import { sanitizeText } from "./sanitize.js";

/**
 * What a guest may add to a new tour booking besides the main fields.
 *
 * TourBooking.metadata also holds what NoLSAF itself writes later: pickup
 * checks, trip members, ratings, documents. So nothing the guest sends is
 * copied as it came: only these fields are read, and anything else is dropped.
 */
const word = (max: number) => z.string().transform((v) => sanitizeText(v).trim().slice(0, max));

const airport = z.object({
  id: word(60),
  label: word(160),
  shortLabel: word(80).nullish(),
  city: word(80).nullish(),
  iataCode: word(8).nullish(),
  lat: z.number().min(-90).max(90).nullish().catch(null),
  lng: z.number().min(-180).max(180).nullish().catch(null),
});

const extras = z.object({
  departureAirport: airport.nullish().catch(null),
  hotelLodgeBooking: z.object({ wantsToBookViaNolsaf: z.boolean().nullish() }).optional().catch(undefined),
  sex: word(20).nullish().catch(null),
});

export function tourGuestExtras(value: unknown): z.infer<typeof extras> {
  const read = extras.safeParse(value);
  return read.success ? read.data : {};
}
