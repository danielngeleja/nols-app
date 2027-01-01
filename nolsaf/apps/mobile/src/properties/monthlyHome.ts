import type { HouseRules } from "./propertyServices";
import type { LongStayDetails, MonthlyOffer, PublicPropertyCard, PublicPropertyDetail } from "./types";

type Card = Pick<PublicPropertyCard, "rentalMode" | "longStay" | "monthly" | "stayView">;

/** Opened by its monthly rent: a home let only by the month, or a nightly one that also is, found among the long stays. */
export const isMonthlyCard = (card: Card) => card.rentalMode === "LONG_STAY" || (card.stayView === "month" && Boolean(card.monthly));

/** The rent such a card shows. */
export const cardRent = (card: Card) => card.rentalMode === "LONG_STAY" ? card.longStay ?? null : card.monthly ?? null;

export type LeaseChoice = { terms: LongStayDetails; roomCode: string | null; options: Array<{ code: string; label: string; monthlyRent: number }> };

/**
 * The lease a home offers. A home can let several of its unit types by the month,
 * each with its own rent and dates; `picked` is the one the visitor chose.
 */
export function leaseOf(detail: Pick<PublicPropertyDetail, "rentalMode" | "longStay" | "monthly">, monthly: boolean, picked: string | null): LeaseChoice | null {
  const offer: MonthlyOffer | null | undefined = detail.rentalMode === "LONG_STAY" ? detail.longStay : monthly ? detail.monthly : null;
  if (!offer) return null;
  const own = (offer.options ?? []).filter((option) => option.room);
  const chosen = own.find((option) => option.room?.code === picked);
  const terms = chosen ? { ...offer, ...chosen } : offer;
  return {
    terms,
    roomCode: terms.room?.code ?? null,
    options: own.map((option) => ({ code: option.room!.code, label: option.room!.label, monthlyRent: option.monthlyRent }))
  };
}

/**
 * The rules a tenant lives by. A home let only by the month keeps them as its house
 * rules. A nightly place that is also let by the month has its own for tenants: the
 * nightly guests' times and rules are not theirs, only the safety equipment is shared.
 */
export function leaseRules(detail: Pick<PublicPropertyDetail, "rentalMode">, terms: Pick<LongStayDetails, "residencyRules">, nightly: HouseRules | null): HouseRules | null {
  if (detail.rentalMode === "LONG_STAY") return nightly;
  const own = terms.residencyRules;
  const nights = own?.overnightNights || 7;
  const notes = [
    own?.smokingPolicy === "outside" ? "Smoking outside only" : "",
    own?.overnightGuests === "none" ? "No overnight visitors" : own?.overnightGuests === "allowed" ? "Overnight visitors are welcome"
      : own?.overnightGuests === "limited" ? `Overnight visitors up to ${nights} ${nights === 1 ? "night" : "nights"} a month` : "",
    own?.quietHours?.trim() ? `Quiet hours ${own.quietHours.trim()}` : "",
    own?.other?.trim() ?? ""
  ].filter(Boolean);
  const rules: HouseRules = {
    ...(own?.smokingPolicy === "none" || own?.smokingPolicy === "allowed" ? { smoking: own.smokingPolicy === "none" } : {}),
    ...(nightly?.safetyMeasures?.length ? { safetyMeasures: nightly.safetyMeasures } : {}),
    ...(notes.length ? { other: notes.join("\n") } : {})
  };
  return Object.keys(rules).length ? rules : null;
}

/**
 * What the home offers a tenant. An add-on lists what the owner added for tenants, and leaves out
 * the breakfast that belongs to the price of a night.
 */
export function leaseOffers(detail: Pick<PublicPropertyDetail, "rentalMode">, terms: Pick<LongStayDetails, "residencyRules">, roomCode: string | null, nightly: string[]): string[] {
  if (detail.rentalMode === "LONG_STAY") return nightly;
  const extras = (terms.residencyRules?.monthlyAmenities ?? []).filter((group) => group.roomCode == null || group.roomCode === roomCode).flatMap((group) => group.items);
  return [...new Set([...extras, ...nightly.filter((item) => !/^breakfast\b/i.test(item))])];
}

/** The photos a tenant opens on: this home first, then the shared ones. The other homes' own photos stay out. */
export function leasePhotos(detail: Pick<PublicPropertyDetail, "images" | "photoAreas" | "roomsSpec">, terms: Pick<LongStayDetails, "residencyRules">, roomCode: string | null): { images: string[]; areas: Record<string, string> | null } {
  const groups = terms.residencyRules?.monthlyPhotos ?? [], mine = groups.find((group) => group.roomCode === roomCode)?.photos ?? [];
  if (!mine.length) return { images: detail.images, areas: detail.photoAreas ?? null };
  const own = new Set(mine.map(({ url }) => url)), rooms = Array.isArray(detail.roomsSpec) ? detail.roomsSpec : [];
  const others = new Set([
    ...groups.filter((group) => group.roomCode !== roomCode).flatMap((group) => group.photos.map(({ url }) => url)),
    ...rooms.filter((room) => roomCode && (room.code ?? room.roomCode ?? roomCode) !== roomCode).flatMap((room) => Array.isArray(room.roomImages) ? room.roomImages : [])
  ]);
  return { images: [...own, ...detail.images.filter((url) => !own.has(url) && !others.has(url))], areas: { ...detail.photoAreas, ...Object.fromEntries(mine.map(({ url, area }) => [url, area])) } };
}
