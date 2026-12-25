import jwt, { type Algorithm } from "jsonwebtoken";
import { publicLinkSigningSecret, verifyWithAnyPublicLinkSecret } from "./publicLinkSecrets.js";

export type TourDocumentKind = "voucher" | "receipt";

export type TourDocumentTokenPayload = {
  typ: "TOUR_DOCUMENT";
  bookingId: number;
  userId: number;
  kind: TourDocumentKind;
};

const ISSUER = "nolsaf-tour-document";
const ALGORITHMS: Algorithm[] = ["HS256"];
const MAX_TOKEN_LENGTH = 2048;

export function signTourDocumentToken(bookingId: number, userId: number, kind: TourDocumentKind): string {
  const payload: TourDocumentTokenPayload = { typ: "TOUR_DOCUMENT", bookingId, userId, kind };
  return jwt.sign(payload, publicLinkSigningSecret("tour_document_secret_missing"), {
    issuer: ISSUER,
    subject: String(bookingId),
    algorithm: "HS256",
    expiresIn: "10m",
  });
}

export function verifyTourDocumentToken(token: string): TourDocumentTokenPayload | null {
  try {
    if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null;
    const decoded = verifyWithAnyPublicLinkSecret<TourDocumentTokenPayload>(token, { issuer: ISSUER, algorithms: ALGORITHMS });
    if (!decoded) return null;
    if (decoded.typ !== "TOUR_DOCUMENT") return null;
    if (decoded.kind !== "voucher" && decoded.kind !== "receipt") return null;
    if (!Number.isInteger(Number(decoded.bookingId)) || !Number.isInteger(Number(decoded.userId))) return null;
    return decoded;
  } catch {
    return null;
  }
}
