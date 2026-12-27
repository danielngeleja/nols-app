import { Linking } from "react-native";
import { apiBaseUrl, apiRequest, apiUploadFile } from "../lib/apiClient";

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

export async function openLongStayPaymentGuide(propertySlug: string, roomCode: string | null = null) {
  const room = roomCode ? `?room=${encodeURIComponent(roomCode)}` : "";
  const url = `${apiBaseUrl()}/api/public/properties/${encodeURIComponent(propertySlug)}/long-stay-payment-guide.pdf${room}`;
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
  endDate?: string | null;
  confirmBy?: string | null;
  paymentDueAt?: string | null;
  /** Set while the tenant still has to answer a reported problem. */
  replyBy?: string | null;
  /** The tenant has not yet said that they have the keys. */
  needsHandover?: boolean;
  currency?: string | null;
  monthlyRent?: number | null;
};

export type StayProblemReason = { code: string; label: string; severity: "ISSUE" | "HOLD" | "EMERGENCY" };
export type StayProblems = {
  reasons: StayProblemReason[];
  emergencyNumber: string;
  mine: { label: string; at: string; held: boolean; severity: StayProblemReason["severity"]; closed: boolean; closedAt: string | null; outcome: string | null }[];
};
export type StayDispute = {
  label: string | null; mine: boolean; canReply: boolean; replyBy: string | null;
  replied: { text: string; at: string } | null; decideBy: string;
};
export type CancelTerms = { daysToMoveIn: number; refundToTenant: number; landlordPayout: number; nolsafKeeps: number };

export type StayQuote = {
  /** Sent back with the request, so a price that moved is never agreed to unseen. */
  quoteVersion?: string;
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
  home: { title: string; area: string; terms?: { noticePeriodDays?: number | null; minTermMonths?: number | null; maxTermMonths?: number | null } | null } | null;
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
  moveIn: { tenantConfirmedAt: string | null; landlordConfirmedAt: string | null; balanceMismatch: boolean; acceptsLateHandover?: boolean; tenantBalanceAmount?: number | null; landlordBalanceAmount?: number | null };
  cancellation?: CancelTerms | null;
  notice?: { givenBy: "TENANT" | "LANDLORD"; givenAt: string } | null;
  problems?: StayProblems;
  dispute?: StayDispute | null;
  events: { type: string; text: string | null; by: string; at: string; photos?: string[] }[];
};

export type StayLease = { version: string | null; hash: string; text: string };
/** NONE: the lease leaves no balance to pay. */
export type BalanceMethod = "BANK" | "MOBILE_MONEY" | "NONE";
export type StayIdentity = {
  status: "NONE" | "PENDING" | "APPROVED" | "REJECTED";
  idExpiresOn: string | null;
  rejectReason: string | null;
  expiring: boolean;
  barred: boolean;
  phoneVerified: boolean;
};

export function quoteStay(token: string, property: string, termMonths: number, roomCode?: string | null) {
  const query = new URLSearchParams({ property, termMonths: String(termMonths), ...(roomCode ? { room: roomCode } : {}) });
  return apiRequest<{ quote: StayQuote }>(`${base}/quote?${query}`, { token });
}

export function requestStay(token: string, body: { property: string; termMonths: number; moveInDate: string; quoteVersion?: string; roomCode?: string | null }) {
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

/** The reason decides what happens: a repair is followed up, a home without keys pauses the booking. */
export function reportStayProblem(token: string, ref: string, code: string, note: string) {
  return apiRequest<{ severity?: StayProblemReason["severity"]; frozen?: boolean }>(`${tenancyPath(ref)}/dispute`, { method: "POST", token, body: { code, note } });
}

export function answerStayProblem(token: string, ref: string, text: string) {
  return apiRequest<unknown>(`${tenancyPath(ref)}/dispute/reply`, { method: "POST", token, body: { text } });
}

/** Before any payment. */
export function withdrawStay(token: string, ref: string, reason: string) {
  return apiRequest<unknown>(`${tenancyPath(ref)}/cancel`, { method: "POST", token, body: { reason } });
}

export function readCancelTerms(token: string, ref: string) {
  return apiRequest<{ terms: CancelTerms; currency: string }>(`${tenancyPath(ref)}/cancel-terms`, { token });
}

/** After payment: the server decides the refund. */
export function cancelPaidStay(token: string, ref: string, reason: string) {
  return apiRequest<unknown>(`${tenancyPath(ref)}/cancel-booking`, { method: "POST", token, body: { reason } });
}

/** The lease then ends on that day. It cannot be taken back. */
export function giveStayNotice(token: string, ref: string, leaveOn: string, reason: string) {
  return apiRequest<unknown>(`${tenancyPath(ref)}/notice`, { method: "POST", token, body: { leaveOn, reason: reason || null } });
}

/** A new request that starts the day this lease ends. Asking twice gives the same one back. */
export function renewStay(token: string, ref: string, termMonths: number) {
  return apiRequest<{ ref: string }>(`${tenancyPath(ref)}/renew`, { method: "POST", token, body: { termMonths } });
}

export async function uploadConditionPhoto(token: string, photo: { uri: string; name: string; type: string; file?: File | null }) {
  const saved = await apiUploadFile<{ secure_url?: string }>("/api/uploads/cloudinary/upload?folder=uploads", { token, file: photo, fields: { folder: "uploads" } });
  if (!saved.secure_url) throw new Error("A photo was not saved. Try again.");
  return saved.secure_url;
}

/** Kept as proof: the API never lets anyone change or remove them. */
export function saveConditionPhotos(token: string, ref: string, urls: string[]) {
  return apiRequest<{ added: number }>(`${tenancyPath(ref)}/photos`, { method: "POST", token, body: { urls } });
}

export const stayReceiptPath = (ref: string) => `${tenancyPath(ref)}/pdf`;

export function readStayIdentity(token: string) {
  return apiRequest<StayIdentity>(`${base}/identity`, { token });
}
