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
