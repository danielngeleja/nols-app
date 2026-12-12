import { Linking } from "react-native";
import { apiBaseUrl, apiRequest } from "../lib/apiClient";

const base = "/api/customer/long-stay";
const tenancyPath = (ref: string) => `${base}/tenancies/${encodeURIComponent(ref)}`;

export type LongStayEnquiryKind = "QUESTION" | "VISIT";
export type LongStayEnquiry = {
  ref: string;
  kind: LongStayEnquiryKind;
  text: string;
  slots: string[];
  status: "OPEN" | "ANSWERED" | "CLOSED";
  answer: string | null;
  visitAt: string | null;
  home: { key: string | null } | null;
};

export function listLongStayEnquiries(token: string) {
  return apiRequest<{ items: LongStayEnquiry[] }>(`${base}/enquiries`, { token });
}

export function sendLongStayEnquiry(token: string, body: { property: string; kind: LongStayEnquiryKind; text: string; slots?: string[] }) {
  return apiRequest<LongStayEnquiry>(`${base}/enquiries`, { token, method: "POST", body });
}

export async function openLongStayPaymentGuide(propertySlug: string) {
  const url = `${apiBaseUrl()}/api/public/properties/${encodeURIComponent(propertySlug)}/long-stay-payment-guide.pdf`;
  let filesystem: typeof import("expo-file-system");
  let sharing: typeof import("expo-sharing");
  try {
    filesystem = require("expo-file-system") as typeof import("expo-file-system");
    sharing = require("expo-sharing") as typeof import("expo-sharing");
    void filesystem.Paths.cache;
  } catch {
    return Linking.openURL(url);
  }
  if (!(await sharing.isAvailableAsync())) return Linking.openURL(url);
  const filename = `NoLSAF-Payment-Guide-${propertySlug.slice(-40).replace(/[^a-z0-9-]+/gi, "-")}.pdf`;
  const file = await filesystem.File.downloadFileAsync(url, new filesystem.File(filesystem.Paths.cache, filename), {
    headers: { Accept: "application/pdf", "X-NoLSAF-Client": "TRAVELLER_APP" },
    idempotent: true,
  });
  await sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: "Open or save your payment guide" });
}

export type StaySummary = {
  ref: string;
  status: string;
  homeTitle: string | null;
  moveInDate: string | null;
  termMonths: number | null;
  leaseSigned: { tenant: boolean; landlord: boolean } | null;
};

export type StayQuote = {
  currency: string;
  monthlyRent: number;
  upfrontMonths: number;
  tenantFee: number;
  bookingAmount: number;
  balanceDue: number;
};

export type TenantStay = {
  ref: string;
  status: string;
  home: { title: string; area: string } | null;
  confirmBy: string | null;
  contactsShared: boolean;
  otherParty: { name: string | null; phone: string | null };
  cancelReason: string | null;
  offer: { moveInDate: string; termMonths: number; endDate: string | null } | null;
  money: StayQuote | null;
  lease: { version: string | null; hash: string; tenantAcceptedAt: string | null; landlordAcceptedAt: string | null } | null;
  paymentDueAt: string | null;
  paidAt: string | null;
  receiptAmount: number | null;
  moveIn: { tenantConfirmedAt: string | null; landlordConfirmedAt: string | null; balanceMismatch: boolean };
  events: { type: string; text: string | null; by: string; at: string; photos?: string[] }[];
};

export type StayLease = { version: string | null; hash: string; text: string };
export type BalanceMethod = "BANK" | "MOBILE_MONEY";
export type StayIdentity = {
  status: "NONE" | "PENDING" | "APPROVED" | "REJECTED";
  idExpiresOn: string | null;
  rejectReason: string | null;
  expiring: boolean;
  barred: boolean;
  phoneVerified: boolean;
};

export function quoteStay(token: string, property: string, termMonths: number) {
  const query = new URLSearchParams({ property, termMonths: String(termMonths) });
  return apiRequest<{ quote: StayQuote }>(`${base}/quote?${query}`, { token });
}

export function requestStay(token: string, body: { property: string; termMonths: number; moveInDate: string }) {
  return apiRequest<{ ref: string; status: string }>(`${base}/reservations`, { method: "POST", token, body });
}

export function listTenantStays(token: string, scope: "open" | "closed", page: number) {
  return apiRequest<{ items: StaySummary[]; pagination: { page: number; pageSize: number; total: number } }>(
    `${base}/tenancies?scope=${scope}&page=${page}`, { token }
  );
}

export function readTenantStay(token: string, ref: string) {
  return apiRequest<TenantStay>(tenancyPath(ref), { token });
}

export function readStayLease(token: string, ref: string) {
  return apiRequest<StayLease>(`${tenancyPath(ref)}/lease`, { token });
}

export function signStayLease(token: string, ref: string, leaseHash: string) {
  return apiRequest<unknown>(`${tenancyPath(ref)}/lease/accept`, { method: "POST", token, body: { leaseHash } });
}

export function startStayCardPayment(token: string, ref: string) {
  return apiRequest<{ checkoutUrl?: string; returnClient?: "app" | "web" }>(
    "/api/payments/coralcommerce/card/tenancy/initiate", { method: "POST", token, body: { ref, client: "app" } }
  );
}

export function confirmStayMoveIn(token: string, ref: string, balanceAmount: number, method: BalanceMethod) {
  return apiRequest<unknown>(`${tenancyPath(ref)}/move-in/confirm`, {
    method: "POST", token, body: { balanceAmount, method, keysReceived: true, matchesListing: true }
  });
}

export function reportStayProblem(token: string, ref: string, reason: string) {
  return apiRequest<unknown>(`${tenancyPath(ref)}/dispute`, { method: "POST", token, body: { reason } });
}

export function readStayIdentity(token: string) {
  return apiRequest<StayIdentity>(`${base}/identity`, { token });
}
