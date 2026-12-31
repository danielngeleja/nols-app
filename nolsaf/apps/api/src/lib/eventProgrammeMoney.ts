/**
 * The money of one event stay (docs/SPONSORED_EVENTS_STRATEGY.md, section 3).
 * Sums only; nothing here reads the database.
 *
 *   runner pays = owner receives + contribution + commission + entries + transport
 *
 * The contribution comes out of the owner's own price, on event nights only.
 * The commission is unchanged. Entry money is a separate figure from the first
 * line to the last, so no payout can ever include it.
 */
import { roundMoney } from "./accommodationPayout.js";
import { accommodationTotals } from "./stayPrice.js";
import { addDays } from "./salesEvents.js";

/** How many of a stay's nights are nights of the event. All days are "YYYY-MM-DD"; `last` is a night slept. */
export function eventNightsIn(stay: { checkIn: string; checkOut: string }, event: { first: string; last: string }): number {
  const from = stay.checkIn > event.first ? stay.checkIn : event.first, end = addDays(event.last, 1), to = stay.checkOut < end ? stay.checkOut : end;
  return Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));
}

/** The stay to offer for the event: every night of it that is still to come, leaving the morning after the last. */
export function eventStayDays(event: { first: string; last: string }, today: string): { checkIn: string; checkOut: string } {
  return { checkIn: event.first > today ? event.first : today, checkOut: addDays(event.last, 1) };
}

/** The price the owner promised for this room, or null when the room was not in the terms. Named as roomPrices() names it. */
export function promisedPrice(prices: unknown, room: any | null, index = -1): number | null {
  const list = Array.isArray(prices) ? prices : typeof prices === "string" ? (() => { try { return JSON.parse(prices); } catch { return []; } })() : [];
  const name = room ? String(room.roomType || room.name || `Room ${index + 1}`).slice(0, 120) : "Every room";
  const found = list.find((p: any) => p?.room === name) ?? (list.length === 1 && list[0]?.room === "Every room" ? list[0] : null);
  const price = Number(found?.price);
  return Number.isFinite(price) && price > 0 ? price : null;
}

export type EventStayMoney = {
  /** The owner's price for the whole stay. */
  stayNet: number;
  contribution: number;
  /** What the owner receives. */
  ownerNet: number;
  commission: number;
  /** What the guest pays for the stay: the three above together. */
  accommodation: number;
  entryAmount: number;
};

export function eventStayMoney(input: {
  /** The owner's nightly price today, and what they promised for event nights. */
  price: number; promised: number | null;
  nights: number; eventNights: number; room: any | null; roomsQty: number; guestCount: number;
  commissionPercent: number; percent: number; entries: number; entryFee: number;
}): EventStayMoney {
  const same = { room: input.room, roomsQty: input.roomsQty, guestCount: input.guestCount, commissionPercent: input.commissionPercent };
  // The promise is "as it is today, or lower": a price raised later never reaches a runner.
  const during = accommodationTotals({ ...same, pricePerNight: input.promised == null ? input.price : Math.min(input.price, input.promised), nights: input.eventNights });
  const around = accommodationTotals({ ...same, pricePerNight: input.price, nights: input.nights - input.eventNights });
  const stayNet = roundMoney(during.accommodationNet + around.accommodationNet), accommodation = roundMoney(during.accommodationGross + around.accommodationGross);
  const contribution = roundMoney(during.accommodationNet * input.percent / 100);
  return { stayNet, contribution, ownerNet: roundMoney(stayNet - contribution), commission: roundMoney(accommodation - stayNet), accommodation, entryAmount: roundMoney(input.entries * input.entryFee) };
}

/** How a refund or chargeback of the stay divides between the stay and the owner's contribution. */
export function splitStayRefund(returned: number, paidForStay: number, contribution: number): { stay: number; contribution: number } {
  if (!(contribution > 0) || !(paidForStay > 0)) return { stay: returned, contribution: 0 };
  const part = returned >= paidForStay ? contribution : roundMoney(returned * contribution / paidForStay);
  return { stay: roundMoney(returned - part), contribution: part };
}
