import { apiRequest, apiUploadFile } from "@nolsaf/native-ui";
import type { AccountDocument } from "./auth";

export type ContactField = "email" | "phone";
export type ContactChallenge = { stage: "AUTHORIZE_EXISTING" | "VERIFY_NEW"; sentTo: string };
export type ContactProof = { currentPassword?: string; totpCode?: string };
export type ProfileFile = { uri: string; name: string; type: string; size?: number; file?: Blob | File | null };

export const allowedOwnerDocuments = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const maxOwnerDocumentBytes = 15 * 1024 * 1024;

export function normalizeOwnerContact(field: ContactField, input: string) {
  if (field === "email") {
    const value = input.trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) && value.length <= 190 ? value : null;
  }
  const number = input.trim().replace(/[\s()-]/g, "");
  const value = /^0\d{9}$/.test(number) ? `+255${number.slice(1)}`
    : /^\d{9}$/.test(number) ? `+255${number}`
    : /^\d{10,15}$/.test(number) ? `+${number}` : number;
  return /^\+[1-9]\d{7,14}$/.test(value) ? value : null;
}

const eatDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" });
function todayDate(now: Date) {
  const parts = Object.fromEntries(eatDay.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function ownerLicenceExpiry(input: string, now = new Date()) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input);
  if (!match) return null;
  const expiresOn = `${match[3]}-${match[2]}-${match[1]}`;
  const date = new Date(`${expiresOn}T23:59:59.999Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== expiresOn || expiresOn < todayDate(now)) return null;
  return { expiresOn, expiresAt: date.toISOString() };
}

export function existingLicenceDate(doc: AccountDocument | undefined) {
  const date = doc?.metadata?.expiresOn ?? doc?.metadata?.expires_on ?? doc?.metadata?.expiresAt;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

export function ownerDocumentStatus(doc: AccountDocument | undefined, licence: boolean, now = new Date()) {
  if (!doc?.url) return { label: "Required", tone: "warning" } as const;
  const status = doc.status?.toUpperCase();
  if (status === "REJECTED") return { label: "Needs replacement", tone: "danger" } as const;
  if (licence && existingLicenceDate(doc) && !ownerLicenceExpiry(existingLicenceDate(doc), now)) return { label: "Expired", tone: "danger" } as const;
  if (status === "APPROVED" || status === "VERIFIED") return { label: "Approved", tone: "primary" } as const;
  if (status === "PENDING" || status === "UNDER_REVIEW") return { label: "In review", tone: "warning" } as const;
  return { label: "Uploaded", tone: "muted" } as const;
}

export async function uploadOwnerProfileFile(token: string, folder: "avatars" | "owner-documents", file: ProfileFile) {
  const result = await apiUploadFile<{ secure_url: string }>("/api/uploads/cloudinary/upload", { token, file, fields: { folder } });
  if (!result?.secure_url?.startsWith("https://")) throw new Error("Storage did not return an upload URL. Try again.");
  return result.secure_url;
}

export function updateOwnerProfile(token: string, body: { fullName?: string; tin?: string; address?: string; avatarUrl?: string }) {
  return apiRequest("/api/account/profile", { token, method: "PUT", body });
}

export function saveOwnerDocument(token: string, type: string, url: string, file: ProfileFile, expiry?: NonNullable<ReturnType<typeof ownerLicenceExpiry>>) {
  return apiRequest<{ data: { doc: AccountDocument } }>("/api/account/documents", {
    token, method: "PUT",
    body: { type, url, metadata: { fileName: file.name, contentType: file.type, size: file.size, uploadedAt: new Date().toISOString(), ...expiry } },
  });
}

export async function requestOwnerContact(token: string, field: ContactField, value: string, proof?: ContactProof) {
  const response = await apiRequest<{ data: ContactChallenge }>("/api/account/contact/request-change", {
    token, method: "POST", body: { field, value, ...proof },
  });
  return contactChallenge(response?.data);
}

export async function authorizeOwnerContact(token: string, field: ContactField, otp: string) {
  const response = await apiRequest<{ data: ContactChallenge }>("/api/account/contact/authorize-change", {
    token, method: "POST", body: { field, otp },
  });
  return contactChallenge(response?.data);
}

export async function confirmOwnerContact(token: string, field: ContactField, otp: string) {
  const response = await apiRequest<{ data: { user?: Partial<import("./auth").AuthUser>; securityCooldownUntil?: string | null } }>("/api/account/contact/confirm-change", {
    token, method: "POST", body: { field, otp },
  });
  return response?.data;
}

function contactChallenge(data?: ContactChallenge) {
  if (data?.stage !== "AUTHORIZE_EXISTING" && data?.stage !== "VERIFY_NEW") throw new Error("The verification code could not be requested.");
  return data;
}
