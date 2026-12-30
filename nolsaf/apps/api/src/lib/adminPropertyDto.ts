import { addonLines, addonRoomLabel } from "./longStay/leaseBlock.js";

export function toAdminPropertyDTO(p: any) {
  return {
    id: p.id,
    status: p.status,
    title: p.title,
    type: p.type,
    description: p.description ?? null,
    hotelStar: p.hotelStar ?? null,
    buildingType: p.buildingType ?? null,
    totalFloors: p.totalFloors ?? null,
    owner: p.owner ? { id: p.owner.id, name: p.owner.name, email: p.owner.email, phone: p.owner.phone ?? null } : null,
    location: {
      regionId: p.regionId, regionName: p.regionName, district: p.district,
      street: p.street, apartment: p.apartment ?? null, city: p.city, zip: p.zip, country: p.country,
      lat: p.latitude, lng: p.longitude, ward: p.ward ?? null,
      /** Set when an admin verified the pin: it is then locked against owner-side edits. */
      verifiedAt: p.locationVerifiedAt instanceof Date ? p.locationVerifiedAt.toISOString() : (p.locationVerifiedAt ?? null),
    },
    rentalMode: p.rentalMode ?? null,
    photos: p.photos ?? [],
    /** Which room each photo shows, as the owner named it. */
    photoAreas: p.photoAreas ?? null,
    roomsSpec: p.roomsSpec ?? [],
    services: p.services ?? null, // Preserve full services object (may contain commissionPercent, discountRules)
    basePrice: p.basePrice,
    currency: p.currency,
    totalBedrooms: p.totalBedrooms ?? null,
    totalBathrooms: p.totalBathrooms ?? null,
    maxGuests: p.maxGuests ?? null,
    layout: p.layout ?? null,
    // Convert Date objects to ISO strings for JSON serialization
    createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
    updatedAt: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : p.updatedAt,
    lastSubmittedAt: p.lastSubmittedAt instanceof Date ? p.lastSubmittedAt.toISOString() : (p.lastSubmittedAt ?? null),
    rejectionReasons: p.rejectionReasons ?? [],
    /** A monthly add-on on this nightly listing (section 16): which room, how many, where it stands. */
    monthlyAddon: p.longStayListing?.kind === "ADDON"
      ? {
          status: p.longStayListing.addonStatus ?? "DRAFT",
          roomCode: p.longStayListing.roomCode ?? null,
          /** null = the whole place */
          room: p.longStayListing.roomCode ? addonRoomLabel(p.roomsSpec, p.longStayListing.roomCode) : null,
          maxLeases: Number(p.longStayListing.maxLeases) || 1,
          /** Every unit type let by the month (empty = the whole place). */
          rooms: (addonLines(p.longStayListing) ?? []).map((l) => ({ roomCode: l.roomCode, room: addonRoomLabel(p.roomsSpec, l.roomCode), maxLeases: l.maxLeases })),
        }
      : null,
  };
}
