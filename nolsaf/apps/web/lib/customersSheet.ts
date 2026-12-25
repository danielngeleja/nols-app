// One customer in the admin list, in words, and the figures over them.

import type { Month } from "@/components/admin/Picture";

export type Stage = "PAID" | "TRIED" | "NEVER";
export type CustomerRow = {
  stage?: Stage;
  id: number; name: string | null; displayName?: string; bookingGuestName?: string | null; email: string | null; phone: string | null; createdAt: string; deleted?: boolean;
  registrationStatus?: "COMPLETE" | "INCOMPLETE"; registrationSource?: string; emailVerifiedAt: string | null; phoneVerifiedAt: string | null; twoFactorEnabled: boolean; suspendedAt?: string | null; isDisabled?: boolean | null;
  paidStays?: number; totalSpent?: number; lastBookingDate?: string | null; bookingCount?: number; extraRoles?: { label: string; active: boolean }[];
  activityCounts?: { accommodationBookings: number; tourBookings: number; groupBookings: number; transportBookings: number };
};
export type CustomerFigures = {
  totalCustomers: number; verified: number; incomplete: number; suspended: number; deleted: number; booked: number; paid: number; repeat: number; email: number; phone: number; twoStep: number;
  newCustomersLast7Days: number; newCustomersLast30Days: number; paidForStays: number; stays: Record<string, number>; services: { stays: number; tours: number; groups: number; rides: number };
  recent: Array<Pick<CustomerRow, "id" | "name" | "email" | "phone" | "createdAt" | "emailVerifiedAt" | "phoneVerifiedAt">>; months: Month[];
};

/** Never "Incomplete profile" as a name: say what is known. */
export const customerName = (row: Pick<CustomerRow, "name" | "email" | "phone" | "deleted" | "bookingGuestName">) => (row.deleted ? "Deleted customer" : row.name?.trim() || row.bookingGuestName?.trim() || row.email || row.phone || "Name not set");
/** "JAMES SAMIKE" as people write it. A name in mixed case is left as typed. */
export const tidyName = (name: string) => (/\p{Ll}/u.test(name) ? name : name.toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (letter) => letter.toUpperCase()));
/** The name they gave, or nothing: a phone number or an address is not a name. */
export const givenName = (row: Pick<CustomerRow, "name" | "bookingGuestName">) => { const name = row.name?.trim() || row.bookingGuestName?.trim() || ""; return name ? tidyName(name) : null; };
/** The one thing about this account an admin should see first, or nothing. */
export const customerMark = (row: CustomerRow) => (row.deleted ? null : row.suspendedAt || row.isDisabled ? "Suspended" : row.registrationStatus === "INCOMPLETE" ? "Details missing" : null);
/** What they booked, one entry per service they used. Stays include those booked by phone number before the account. */
export function servicesOf(row: CustomerRow) {
  const { tourBookings = 0, groupBookings = 0, transportBookings = 0, accommodationBookings = 0 } = row.activityCounts ?? {};
  const stays = Math.max(accommodationBookings, (row.bookingCount ?? 0) - tourBookings - groupBookings - transportBookings);
  return ([["stays", stays], ["tours", tourBookings], ["groups", groupBookings], ["rides", transportBookings]] as Array<["stays" | "tours" | "groups" | "rides", number]>).filter(([, count]) => count > 0);
}
const VIA: Record<string, string> = { WEB: "on the website", TRAVELLER_APP: "in the traveller app", DRIVER_APP: "in the driver app", PARTNERS_APP: "in the partners app" };
export const joinedVia = (source?: string) => VIA[source ?? ""] ?? "";

/** Stays by where they stand, in the order a stay goes through. */
export function stayStates(stays: Record<string, number>) {
  const known = [["Not paid", "wait", ["NEW"]], ["Paid, coming", "blue", ["CONFIRMED"]], ["Staying now", "deep", ["PENDING_CHECKIN", "CHECKED_IN"]], ["Stayed", "olive", ["CHECKED_OUT"]], ["Cancelled", "orange", ["CANCELED"]]] as const;
  const used = new Set<string>(known.flatMap(([, , keys]) => keys)), rest = Object.entries(stays).reduce((sum, [key, count]) => (used.has(key) ? sum : sum + count), 0);
  return [...known.map(([name, tone, keys]) => ({ name: name as string, tone: tone as string, count: keys.reduce((sum, key) => sum + (stays[key] ?? 0), 0) })), ...(rest ? [{ name: "Other", tone: "grey", count: rest }] : [])];
}
