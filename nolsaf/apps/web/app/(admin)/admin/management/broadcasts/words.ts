// What the pages of "Messages to users" call things.

export type Kind = "NOTICE" | "GREETING" | "OFFER";
export type Group = "GUESTS" | "OWNERS" | "DRIVERS" | "OPERATORS" | "PARTNERS";
export type State = "SCHEDULED" | "SENDING" | "SENT" | "STOPPED";
export type Reason = "NO_PHONE" | "NOT_AGREED" | "STOPPED" | "SAME_PHONE" | "BLOCKED" | "CANCELLED";
export type Result = { inApp: number; sent: number; waiting: number; failed: number; skipped: number };
export type Message = {
  reference: string; kind: Kind; title: string; body: string; smsText: string | null; inApp: boolean; groups: Group[]; region: string | null; activeDays: number | null;
  state: State; sendAt: string; startedAt: string | null; finishedAt: string | null; expected: number; expectedSms: number; listed: boolean; by: string | null; result: Result;
};
export type Detail = Message & { stoppedBy: string | null; reasons: Partial<Record<Reason, number>>; reached: Partial<Record<Group, number>> };
export type Count = { people: number; inApp: number; sms: number; groups: Record<Group, number>; left: { NO_PHONE: number; NOT_AGREED: number; STOPPED: number } };

export const GROUPS: Record<Group, string> = { GUESTS: "Guests", OWNERS: "Owners", DRIVERS: "Drivers", OPERATORS: "Tour operators", PARTNERS: "Sales partners" };
export const KINDS: Record<Kind, { name: string; note: string }> = {
  GREETING: { name: "Greeting", note: "A wish only, nothing to sell. In the app for everyone, SMS to partners, and to guests who said yes to news" },
  NOTICE: { name: "Notice", note: "Something they must know, such as a policy change. Everyone gets it" },
  OFFER: { name: "Offer", note: "Only people who said yes to offers and news" },
};
export const REASONS: Record<Reason, string> = { NO_PHONE: "no phone number", NOT_AGREED: "did not say yes to news", STOPPED: "asked us to stop", SAME_PHONE: "this phone already got it", BLOCKED: "account blocked or closed", CANCELLED: "stopped before their turn" };

export const number = (value: number) => value.toLocaleString("en-US");
export const toWhom = (m: { groups: Group[]; region: string | null }) => `${m.groups.length === 5 ? "All groups" : m.groups.map((group) => GROUPS[group]).join(", ")}${m.region ? ` in ${placeName(m.region)}` : ""}`;
export const placeName = (region: string) => region.toLowerCase().replace(/-/g, " ").replace(/\b([a-z])/g, (letter) => letter.toUpperCase()).replace(/\bEs\b/, "es");

const GSM = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ ÆæßÉ!"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà]*$/;
/** The same sum the server makes (apps/api/src/lib/userMessages.ts): how many SMS one text is charged as. */
export function smsParts(text: string): { parts: number; plain: boolean } {
  const bare = text.replace(/[\^{}\\[\]~|€]/g, ""), plain = GSM.test(bare);
  const length = plain ? text.length * 2 - bare.length : text.length, [one, more] = plain ? [160, 153] : [70, 67];
  return { parts: length <= one ? (length ? 1 : 0) : Math.ceil(length / more), plain };
}
export const smsShown = (text: string, kind: Kind) => (kind !== "OFFER" || !text ? text : `${text} Acha/Stop: nolsaf.com/stop/k7Rw2mTxQa`);
