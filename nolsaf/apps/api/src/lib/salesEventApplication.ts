/**
 * What a sales partner answers when they suggest an event, and what an admin reads before deciding.
 * The proof is a photo kept privately, like visit photos: uploaded by the API, never public.
 */
import { v2 as cloudinary } from "cloudinary";
import { z } from "zod";
import { sanitizeText } from "./sanitize.js";
import { eventTablesMissing } from "./salesEventCredit.js";

export const MAX_PROOF_BYTES = 5 * 1024 * 1024;
const words = (min: number, max: number) => z.string().trim().min(min).max(max).transform((v) => sanitizeText(v));
/** A phone number of nine digits or more, or an email address. */
export const reachable = (value: string) => value.replace(/\D/g, "").length >= 9 || /^\S+@\S+\.\S{2,}$/.test(value.trim());

export const applicationFields = {
  kind: z.enum(["RACE", "MATCH", "CONFERENCE", "FESTIVAL", "OTHER"]),
  organiser: words(3, 120), organiserContact: words(5, 160).refine(reachable),
  proofKind: z.enum(["POSTER", "LETTER", "NEWS"]), tie: z.enum(["ORGANISER", "TAKING_PART", "ANNOUNCED"]),
  crowd: z.enum(["UNDER_500", "TO_2000", "TO_10000", "OVER_10000"]), guestsFrom: z.enum(["SAME_CITY", "REGIONS", "ABROAD"]), nights: z.number().int().min(1).max(4),
  ownStays: z.enum(["HAVE", "BRING", "NONE"]), sharePlan: words(6, 300), declared: z.literal(true),
};
const ASKED: Record<string, string> = {
  name: "Give the full name of the event.", kind: "Choose the kind of event.", country: "Choose the country.", region: "Add the city.", venue: "Name the stadium or start line.", organiser: "Name the organiser.",
  organiserContact: "Give the organiser's phone number or email.", officialUrl: "The organiser's page must start with https://", proofKind: "Choose the proof you can show.", proofUrl: "The link to the news or post must start with https://", tie: "Say how you know this event.",
  crowd: "Choose how many people are expected.", guestsFrom: "Choose where the people come from.", nights: "Choose how many nights most will stay.", ownStays: "Say if you have stays near it.", sharePlan: "Say how you will share it.", declared: "Confirm that what you wrote is true.",
};
export const refusedWhy = (error: z.ZodError) => ASKED[String(error.issues[0]?.path[0] ?? "")] ?? "Some answers are missing. Check each part and send again.";

const HOTEL = /hotel|lodge|resort|motel|guest ?house/i;
/** Answers that look like a hotel's own, not an event's. The partner has to explain them. */
export const looksLikeHotel = (kind: string, venue: string | null | undefined, website: string | null | undefined) =>
  [kind !== "CONFERENCE" && HOTEL.test(venue ?? "") && "The start place looks like a hotel", HOTEL.test(website ?? "") && "The website looks like a hotel's, not the organiser's"].filter(Boolean) as string[];

/** The same number or address as the partner's own account. */
export function ownContact(contact: string, user: { email?: string | null; phone?: string | null } | null | undefined): boolean {
  const digits = (value: string) => value.replace(/\D/g, "").slice(-9), mail = user?.email?.trim().toLowerCase();
  return Boolean((mail && contact.toLowerCase().includes(mail)) || (user?.phone && digits(user.phone).length === 9 && digits(contact) === digits(user.phone)));
}

/** Their own answers, for the partner who sent them: without the organiser's contact, and never the photo itself. */
export async function ownAnswers(db: any, eventIds: number[]): Promise<Map<number, any>> {
  const rows = eventIds.length && db.salesEventApplication ? await db.salesEventApplication.findMany({ where: { eventId: { in: eventIds } } }).catch((error: unknown) => { if (eventTablesMissing(error)) return []; throw error; }) : [];
  return new Map(rows.map(({ eventId, kind, organiser, proofKind, proofUrl, tie, crowd, guestsFrom, nights, ownStays, ownStaysNear, sharePlan }: any) => [eventId, { kind, organiser, proofKind, proofUrl, tie, crowd, guestsFrom, nights, ownStays, ownStaysNear, sharePlan }]));
}

/** What the admin sees. Null for events nobody applied for, and before the table exists. */
export async function readApplication(db: any, event: { id: number; officialUrl?: string | null }, venue: string | null | undefined) {
  const row = await db.salesEventApplication?.findUnique({ where: { eventId: event.id } }).catch((error: unknown) => { if (eventTablesMissing(error)) return null; throw error; });
  if (!row) return null;
  const { kind, organiser, organiserContact, proofKind, proofUrl, tie, crowd, guestsFrom, nights, ownStays, ownStaysNear, sharePlan } = row;
  return {
    kind, organiser, organiserContact, proofKind, proofUrl, hasPhoto: Boolean(row.proofFileId), tie, crowd, guestsFrom, nights, ownStays, ownStaysNear, sharePlan, sentAt: row.createdAt,
    doubts: [...looksLikeHotel(kind, venue, event.officialUrl), guestsFrom === "SAME_CITY" && "Guests live in the same city, so few need a bed", ownStays === "NONE" && "The partner has no stays near it"].filter(Boolean) as string[],
  };
}

/** Told by its first bytes, never by the name or type the browser claims. */
export const isPhoto = (file: Buffer) => file.length > 12 && (file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) || file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) || (file.toString("latin1", 0, 4) === "RIFF" && file.toString("latin1", 8, 12) === "WEBP"));

const FOLDER = "sales-event-proofs/";
const PRIVATE = { type: "authenticated", resource_type: "image" } as const;
const ready = () => {
  const { CLOUDINARY_CLOUD_NAME: cloud_name, CLOUDINARY_API_KEY: api_key, CLOUDINARY_API_SECRET: api_secret } = process.env;
  if (!cloud_name || !api_key || !api_secret) throw new Error("CLOUDINARY_NOT_CONFIGURED");
  cloudinary.config({ cloud_name, api_key, api_secret });
};

export async function saveProof(photo: Buffer, partnerId: number): Promise<string> {
  ready();
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream({ folder: `${FOLDER}${partnerId}`, ...PRIVATE, access_mode: "authenticated", overwrite: false, format: "jpg" }, (error, saved) => (saved?.public_id ? resolve(saved.public_id) : reject(error ?? new Error("PROOF_UPLOAD_FAILED")))).end(photo);
  });
}
/** Best effort: a photo whose application was not saved. */
export const dropProof = async (id: string) => { await cloudinary.uploader.destroy(id, PRIVATE).catch(() => undefined); };
/** A link to the photo that stops working after five minutes. */
export function proofLink(id: string): string | null {
  if (!id.startsWith(FOLDER) || id.includes("..")) return null;
  ready();
  return cloudinary.utils.private_download_url(id, "jpg", { ...PRIVATE, expires_at: Math.floor(Date.now() / 1000) + 300 });
}
