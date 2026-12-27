// The money NoLSAF moves, in words.

export type View = "IN" | "SEND" | "SENT" | "LOST";
export type Period = "all" | "30" | "7" | "today";
export type Sum = { count: number; money: Record<string, number> };
export type DeskRow = {
  key: string; from: "PAYMENT" | "INVOICE" | "CLAIM" | "PAYOUT"; id: number; kind: string; who: string | null; what: string | null; at: string;
  amount: number; currency: string; method: string | null; account: string | null; reference: string | null; providerReference: string | null; state: string;
  invoiceId: number | null; invoiceNumber: string | null; receiptNumber: string | null; owner: string | null; bookingRef: string | null;
  expected: number | null; maybe?: Array<{ who: string | null; what: string | null; bookingRef: string | null; reference: string | null }>;
};
export type Desk = { items: DeskRow[]; total: number; page: number; pageSize: number; kinds: Record<string, number> | null; line: Record<View, Sum>; failed: number; owed: { count: number; amount: number } };

export const money = (amount: number, currency = "TZS") => `${currency === "TZS" ? "TSh" : currency} ${amount.toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
/** Shillings first. Dollars are never added to shillings, so they follow on their own. */
export function sums(sum: Sum): { main: string; more: string | null } {
  const { TZS = 0, ...other } = sum.money, rest = Object.entries(other).map(([currency, amount]) => money(amount, currency));
  return TZS || !rest.length ? { main: money(TZS), more: rest.length ? `and ${rest.join(", ")}` : null } : { main: rest[0], more: rest.length > 1 ? `and ${rest.slice(1).join(", ")}` : null };
}

export const IN_KINDS: Record<string, string> = { STAY: "Stay", TOUR: "Tour", GROUP: "Group stay", LONG_STAY: "Long stay", EVENT: "Event venue", RIDE: "Ride", PLAN: "NoLSAF plan" };
const OUT_KINDS: Record<string, string> = { OWNER_INVOICE: "Owner", OWNER_WITHDRAWAL: "Owner withdrawal", TOUR_BOOKING: "Tour operator", TOUR_ADVANCE: "Operator advance", DRIVER_TRIP: "Driver", SALES_PAYOUT: "Sales partner", TENANCY: "Landlord", EVENT_HIRE: "Venue owner" };
export const kindInWords = (kind: string) => IN_KINDS[kind] ?? OUT_KINDS[kind] ?? "Not known";

const METHODS: Record<string, string> = { MNO: "Mobile money", MOBILE_MONEY: "Mobile money", CARD: "Card", BANK: "Bank", AZAMPAY: "AzamPay", CORALCOMMERCE: "Card", MANUAL_STATEMENT: "Provider statement", MPESA: "M-Pesa" };
export const methodInWords = (method: string | null) => (!method ? "Not saved" : METHODS[method.toUpperCase()] ?? (method === method.toUpperCase() ? method.charAt(0) + method.slice(1).toLowerCase().replace(/_/g, " ") : method));

const STATES: Record<string, string> = {
  RECEIVED: "Received", BY_HAND: "Saved by hand", TO_SEND: "Ready to send", UNMATCHED: "No owner found", WRONG_AMOUNT: "Wrong amount", NOT_SETTLED: "Booking not paid",
  REQUESTED: "Needs approval", APPROVED: "Approved", BATCHED: "In a batch", AUTHORIZED: "Released", SUBMITTED: "On its way", PROCESSING: "On its way", SECURITY_REVIEW: "Held for a check", PAID: "Sent",
};
export const stateInWords = (state: string) => STATES[state] ?? state.charAt(0) + state.slice(1).toLowerCase().replace(/_/g, " ");
/** Only what waits for an admin is orange. */
export const needsYou = (state: string) => ["UNMATCHED", "WRONG_AMOUNT", "NOT_SETTLED", "TO_SEND", "REQUESTED", "SECURITY_REVIEW"].includes(state);

export function inWords(row: Pick<DeskRow, "from" | "state" | "amount" | "currency" | "expected" | "owner" | "who" | "maybe">): string {
  if (row.state === "WRONG_AMOUNT") return `The bill was ${money(row.expected ?? 0, row.currency)}, but ${money(row.amount, row.currency)} arrived. The booking was not confirmed.`;
  if (row.state === "UNMATCHED") return row.maybe?.length ? "This money came without a booking. These unpaid bills have the same amount. Check with the provider first." : "This money came without a booking, and no unpaid bill has the same amount. Ask the provider who paid.";
  if (row.state === "NOT_SETTLED") return "The provider confirmed this money, but the booking still says unpaid. Check the booking, then settle it with the guest.";
  if (row.state === "TO_SEND") return `The claim is approved and no money was sent to ${row.who ?? "the owner"} yet.`;
  if (row.from === "PAYOUT") return row.state === "PAID" ? "The money reached the account below." : row.state === "REQUESTED" ? "An admin must approve this payout in Disbursements." : row.state === "SECURITY_REVIEW" ? "This payout is held. A second look is needed in Disbursements." : "This payout is moving through Disbursements.";
  if (row.state === "BY_HAND") return row.from === "CLAIM" ? "An admin saved this payout by hand. No transfer from NoLSAF is behind it." : "This bill was marked paid without a message from the payment provider.";
  const gap = row.expected == null ? 0 : row.expected - row.amount;
  return gap > 0 ? `The provider confirmed it, ${money(gap, row.currency)} less than the bill. The small difference was accepted.` : "The payment provider confirmed this money.";
}

/** Open on what needs a person: money with no owner, then money to send. */
export const firstView = (line: Record<View, Sum>): View => (line.LOST.count ? "LOST" : line.SEND.count ? "SEND" : "IN");
export const payoutLink = (row: Pick<DeskRow, "from" | "id" | "reference">) => (row.from === "CLAIM" ? `/admin/disbursements?sourceType=OWNER_INVOICE&sourceId=${row.id}` : `/admin/disbursements?q=${encodeURIComponent(row.reference ?? "")}`);
