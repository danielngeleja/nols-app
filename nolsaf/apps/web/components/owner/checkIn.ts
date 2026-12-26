import { easyName, plural } from "./lineDays";
import { shortDay } from "./bookingRow";

export type Pass = {
  bookingId: number;
  bookingReference: string;
  property: { title: string };
  personal: { fullName: string; phone: string; nationality: string };
  booking: {
    roomType: string;
    rooms: number;
    nights: number;
    checkIn: string;
    checkOut: string;
    status: string;
    totalAmount: string;
    ownerBaseAmount?: string;
    includeTransport?: boolean;
  };
};
export type Eligibility = { canValidate: boolean; status: string; reason?: string };

export const CODE_LENGTH = 8;

/** What the owner types: capitals and figures only, never longer than a code. */
export const cleanCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, CODE_LENGTH);

/**
 * NoLSAF never puts 0 or 1 in a code, so one with them cannot be right. Saying
 * so here keeps the owner's three tries for codes that could be.
 */
export const cannotBeCode = (code: string) => /[01]/.test(code);

/**
 * The code inside a scanned or pasted text, or "" when it holds none. A receipt
 * QR with only a booking number is proof of payment, not of the guest's code.
 */
export function codeFrom(raw: string): string {
  const text = String(raw ?? "").trim();
  const fits = (value: unknown) => {
    const code = String(value ?? "").trim().toUpperCase();
    return /^[A-Z0-9]{8}$/.test(code) ? code : "";
  };
  if (text.startsWith("{")) {
    try {
      const data = JSON.parse(text);
      return fits(data?.checkinCode || data?.bookingCode || data?.code);
    } catch { return ""; }
  }
  if (/^https?:/i.test(text)) {
    try {
      const query = new URL(text).searchParams;
      return fits(query.get("code") || query.get("bookingCode") || query.get("checkinCode"));
    } catch { return ""; }
  }
  // Written with gaps, as in "KJ7M 2XQ9" or "KJ7M-2XQ9".
  return fits(text.replace(/[\s-]/g, ""));
}

/** Only a path on this site. "//x" and "/\x" would leave it. */
export const safeReturn = (value: string | null) => (value && /^\/(?![/\\])/.test(value) && !value.includes("\\") ? value : null);

export type PassKind = "go" | "early" | "ended" | "inside" | "closed";

export function kindOf(pass: Pass, eligibility: Eligibility | null): PassKind {
  if (pass.booking.status === "CHECKED_IN") return "inside";
  if (!eligibility || eligibility.canValidate) return "go";
  if (eligibility.status === "BEFORE_CHECKIN") return "early";
  return eligibility.status === "AFTER_CHECKOUT" ? "ended" : "closed";
}

const shown = (value: string | null | undefined) => (value && value !== "-" ? value : "");

export function passWords(pass: Pass, now: number) {
  const b = pass.booking;
  const name = easyName(shown(pass.personal.fullName));
  return {
    name,
    first: name.split(" ")[0],
    initials: name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase(),
    phone: shown(pass.personal.phone),
    from: shown(pass.personal.nationality),
    home: easyName(shown(pass.property.title), "Your home"),
    room: [easyName(shown(b.roomType), ""), b.rooms > 1 ? plural(b.rooms, "room", "rooms") : ""].filter(Boolean).join(", "),
    nights: plural(Math.max(1, b.nights), "night", "nights"),
    starts: shortDay(b.checkIn, now),
    ends: shortDay(b.checkOut, now),
    share: Number(b.ownerBaseAmount ?? 0),
  };
}
