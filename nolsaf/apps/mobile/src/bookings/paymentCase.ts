import type { BookingListItem } from "./types";

/** NoLSAF checked with the provider and no payment arrived: the case no longer holds the booking. */
export function paymentCaseClosedNotPaid(booking: Pick<BookingListItem, "paymentCase">) {
  const c = booking.paymentCase;
  return String(c?.status || "").toUpperCase() === "RESOLVED" && String(c?.resolution || "").toUpperCase() === "NOT_PAID";
}

/** A payment report that still blocks paying again. Matches web account/bookings. */
export function paymentCaseOpen(booking: Pick<BookingListItem, "paymentCase">) {
  return Boolean(booking.paymentCase) && !paymentCaseClosedNotPaid(booking);
}
