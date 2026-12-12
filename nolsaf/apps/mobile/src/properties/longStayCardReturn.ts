import { CardCheckoutBrowserResult, classifyCardCheckoutResult } from "../lib/cardCheckout";

/** The browser return describes the UI outcome. Only a fresh booking can confirm payment. */
export function longStayCardReturn(browser: CardCheckoutBrowserResult, bookingStatus?: string) {
  if (bookingStatus && bookingStatus !== "AWAITING_PAYMENT") return "resolved";
  const outcome = classifyCardCheckoutResult(browser);
  if (outcome.kind === "closed") return bookingStatus ? "closed" : "closed-unverified";
  return outcome.status === "failed" ? "declined" : "checking";
}
