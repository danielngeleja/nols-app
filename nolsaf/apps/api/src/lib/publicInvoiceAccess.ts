// apps/api/src/lib/publicInvoiceAccess.ts
// Shared helpers for short-lived public invoice access tokens.
// Used by the public invoice flow (public.invoices.ts) and by the authenticated
// bookings list (customer.bookings.ts) to deep-link unpaid drafts to the payment page.
import jwt from "jsonwebtoken";
import { publicLinkSigningSecret, verifyWithAnyPublicLinkSecret } from "./publicLinkSecrets.js";

export type PublicInvoiceAccessPayload = {
  typ: "PUBLIC_INVOICE_ACCESS";
  invoiceId: number;
  bookingId: number;
};

export function getPublicInvoiceAccessSecret(): string {
  return publicLinkSigningSecret("public_invoice_access_secret_missing");
}

/** Decode an invoice access token signed with any configured public link secret. */
export function decodePublicInvoiceAccessToken(token: string): PublicInvoiceAccessPayload | null {
  if (!token) return null;
  return verifyWithAnyPublicLinkSecret<PublicInvoiceAccessPayload>(token, { issuer: "nolsaf-public", algorithms: ["HS256"] });
}

export function signPublicInvoiceAccessToken(invoiceId: number, bookingId: number): string {
  const payload: PublicInvoiceAccessPayload = {
    typ: "PUBLIC_INVOICE_ACCESS",
    invoiceId,
    bookingId,
  };

  return jwt.sign(payload, getPublicInvoiceAccessSecret(), {
    expiresIn: "24h",
    issuer: "nolsaf-public",
    subject: String(invoiceId),
  });
}

export function verifyPublicInvoiceAccessToken(token: string, invoiceId: number): boolean {
  const decoded = decodePublicInvoiceAccessToken(token);
  return decoded?.typ === "PUBLIC_INVOICE_ACCESS" && Number(decoded.invoiceId) === invoiceId;
}
