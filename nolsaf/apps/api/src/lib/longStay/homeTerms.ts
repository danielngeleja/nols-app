/**
 * An owner changes only the rent and terms of a monthly-only home. The rest of
 * the listing stays as it is, so nothing else has to be sent back. New terms on
 * a live home go to NoLSAF at once, never into a hidden draft.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { effectiveRoomSelectionCode, roomsSpecEntries } from "../roomSelectionCode.js";
import { LongStayListingError, longStaySubmitRefusal, rowToTerms, validateRentalMode, writeRentalMode } from "./listing.js";

export const homeTermsSchema = z.object({
  terms: z.unknown(),
  /** Monthly rent per unit type, by its code, when the home has several. */
  rents: z.record(z.string().min(1).max(60), z.number().int().positive().max(200_000_000)).optional(),
}).strict();

const print = (row: any) => createHash("sha256").update(JSON.stringify([rowToTerms(row), row?.addonRooms ?? null])).digest("hex");

/** Runs inside a transaction that already holds the property's calendar lock. */
export async function saveHomeTerms(tx: any, propertyId: number, ownerId: number, input: z.infer<typeof homeTermsSchema>) {
  const property = await tx.property.findFirst({
    where: { id: propertyId, ownerId },
    select: { id: true, ownerId: true, title: true, type: true, status: true, rentalMode: true, roomsSpec: true, longStayListing: true },
  });
  if (!property) throw new LongStayListingError("Not found", 404);
  if (property.rentalMode !== "LONG_STAY") throw new LongStayListingError("This listing does not rent by the month only.", 409);
  if (!["APPROVED", "PENDING"].includes(property.status)) throw new LongStayListingError("Open this listing in the editor to change its terms.", 409);

  const rents = new Map(Object.entries(input.rents ?? {}));
  let roomsSpec = property.roomsSpec;
  if (rents.size) {
    roomsSpec = (roomsSpecEntries(property.roomsSpec) as any[]).map((room) => {
      const code = effectiveRoomSelectionCode(room);
      const rent = rents.get(code);
      rents.delete(code);
      return rent == null ? room : { ...room, monthlyRent: rent };
    });
    if (rents.size) throw new LongStayListingError("The unit types changed. Refresh and try again.", 409);
  }
  const change = await validateRentalMode(tx, {
    propertyId, ownerId, propertyType: property.type, rentalMode: "LONG_STAY", roomsSpec, terms: input.terms, assisted: false,
  });
  if (!change.terms) throw new LongStayListingError("Add the monthly rent and terms.");
  await writeRentalMode(tx, propertyId, change);
  const saved = await tx.longStayListing.findUnique({ where: { propertyId } });
  const changed = print(saved) !== print(property.longStayListing);
  const status = changed ? "PENDING" : property.status;
  await tx.property.update({ where: { id: propertyId }, data: { status, ...(input.rents ? { roomsSpec } : {}) } });
  const refusal = await longStaySubmitRefusal(tx, property);
  if (refusal) throw new LongStayListingError(refusal, 409);
  return { title: property.title as string, status, changed, sentForReview: property.status === "APPROVED" && changed };
}
