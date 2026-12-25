/** Working out what someone pasted into the "Is it really NoLSAF?" box. */

export type ContactKind = "PHONE" | "EMAIL" | "WEBSITE" | "SOCIAL";

const SOCIAL = /^(?:https?:\/\/)?(?:[\w-]+\.)*(?:instagram\.com|facebook\.com|fb\.com|x\.com|twitter\.com|tiktok\.com|linkedin\.com|youtube\.com|threads\.(?:net|com))(?:[/?#]|$)/i;
const CHAT = /^(?:https?:\/\/)?(?:wa\.me\/\+?\d|api\.whatsapp\.com\/send)/i;

/** Null when it is none of the four: then nothing is checked and nothing is claimed. */
export function contactKind(raw: string): ContactKind | null {
  const value = tidyContact(raw);
  if (!value || value.length > 500) return null;
  if (/^(?:mailto:)?[^\s@/]+@[^\s@/]+\.[^\s@/]{2,}$/i.test(value)) return "EMAIL";
  if (/^@[\w.]{2,}$/.test(value) || SOCIAL.test(value)) return "SOCIAL";
  if (CHAT.test(value)) return "PHONE";
  if (/^(?:tel:)?\+?[\d\s\-().]{7,}$/i.test(value) && (value.match(/\d/g)?.length ?? 0) >= 7) return "PHONE";
  if (/^https?:\/\/\S+$/i.test(value) || /^(?:[\p{L}\d-]+\.)+[\p{L}]{2,}(?:[/?#]\S*)?$/iu.test(value)) return "WEBSITE";
  return null;
}

/** Phones copy numbers and addresses with invisible marks around them. Marks in the middle stay, so they can be refused. */
export function tidyContact(raw: string): string {
  const value = raw.replace(/^[\s\p{Cc}\p{Cf}]+|[\s\p{Cc}\p{Cf}]+$/gu, "");
  return /^[+\d\s\-().\p{Cf}]+$/u.test(value) ? value.replace(/\p{Cf}/gu, "") : value;
}

/** Why a value cannot be sent for checking, or null. The API refuses the same things by itself. */
export function contactFault(kind: ContactKind | null, raw: string): string | null {
  const value = tidyContact(raw);
  if (!value) return "Paste what contacted you first.";
  if (/[\p{Cc}\p{Cf}]/u.test(value)) return "This has hidden characters, a common trick. Do not use it.";
  if (!kind) return "Paste only the number, email, link or @account, without other words.";
  if (kind === "PHONE") {
    if (CHAT.test(value)) return null;
    let digits = value.replace(/\D/g, "").replace(/^00/, "");
    if (/^0\d{9}$/.test(digits)) digits = `255${digits.slice(1)}`;
    const whole = /^[1-9]\d{6,14}$/.test(digits) && (!digits.startsWith("255") || digits.length === 12);
    return whole ? null : "This is not a full phone number. Count the digits and paste it again.";
  }
  return /[\s<>"'`{}|\\^]/.test(value) ? "This is not a normal address. Do not open it or reply." : null;
}

/** A refused address that borrows our name, or letters that only look like ours. */
export function copiesOurName(raw: string): boolean {
  const plain = raw.normalize("NFKD").toLowerCase();
  return /[^\x00-\x7f]/.test(raw) || /n[o0][l1i][s5]af/.test(plain.replace(/[^a-z0-9]/g, ""));
}

/** An address at our own domain that is not on the list: not a yes, but not a stranger either. */
export function atOurDomain(email: string, website: string | null | undefined): boolean {
  const ours = (website ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
  return !!ours && email.trim().toLowerCase().split("@").pop() === ours;
}
