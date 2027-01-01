/** Sponsored event programmes as owners and sales partners read them (docs/SPONSORED_EVENTS_STRATEGY.md). */
export type Programme = { key: string; title: string; dates: string; slug: string | null; levels: number[]; routeMonths: number; wanted: number; sponsors: Array<{ name: string; role: string }> };
export type Answer = { state: "INTERESTED" | "DECLINED"; rooms: number | null; percent: number | null };
/** ASK: would you host. JOIN: the terms are ready. JOINED: accepted. REMOVED: NoLSAF ended it. */
export type Stage = "ASK" | "JOIN" | "JOINED" | "REMOVED";
export type Joined = { rooms: number; percent: number; until: string; sponsor: string | null; oldDates: boolean };
export type HostPlace = { ref: string; title: string; region: string; venue: string | null; km: number; photo?: string | null; price: number | null; rooms: number | null; asked: number; answer: Answer | null; stage: Stage; joined: Joined | null };
export type OwnerProgramme = Programme & { joinBy: string | null; /** Nights kept for the event. Null until it has exact dates. */ nights?: number | null; places: HostPlace[] };
/** A place the partner signed, on its way to hosting. `earns`: a bonus for it goes to this partner. */
export type PartnerPlace = { title: string; region: string; km: number | null; state: "INVITED" | "INTERESTED" | "DECLINED" | "JOINED" | null; stay: "BOOKED" | "DONE" | null; bonus: "CHECKING" | "READY" | "PAID" | "REFUSED" | null; earns: boolean };
export type PartnerProgramme = Programme & { where: string; link: string; /** Whether owners can accept the terms. */ joining: "NOT_YET" | "OPEN" | "OVER"; /** The event is over; only the partner's places are followed. */ over: boolean; bonus: number | null; places: PartnerPlace[] };

export const shillings = (value: number) => `TSh ${Math.round(value).toLocaleString("en-US")}`;
/** Next to the pin there is no distance worth reading. */
export const howFar = ({ km, venue, region }: Pick<HostPlace, "km" | "venue" | "region">) => {
  // A pin named after its city is not a building to stand beside.
  const spot = venue && !region.toLowerCase().includes(venue.trim().toLowerCase()) ? venue : null;
  return km < 0.5 ? (spot ? `Beside ${spot}` : `In ${venue || region}`) : `${km} km from ${venue || region}`;
};
/** What reaches the owner from one night at this price. */
export const keeps = (price: number, percent: number) => Math.round((price * (100 - percent)) / 100);
/** What each percent makes a place in the event, and what that brings it. The same order the event page uses. */
export function hostRank(level: number, levels: number[]): { name: string; brings: string } {
  if (levels.length > 1 && level >= levels[levels.length - 1]) return { name: "Lead host", brings: "Shown first, with the lead mark" };
  if (levels.length > 2 && level >= levels[1]) return { name: "Key host", brings: "Before others just as near, with a mark" };
  return { name: "Host", brings: "On the event page, by distance" };
}
export const dayWords = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
export const nightWords = (count: number) => `${count} ${count === 1 ? "night" : "nights"}`;
export const roomWords = (count: number) => `${count} ${count === 1 ? "room" : "rooms"}`;

/** What a partner can say to an owner. It promises a chance, never guests or money. */
export function pitch(programme: PartnerProgramme, tongue: "sw" | "en"): string {
  const { title, where, dates, link } = programme;
  return tongue === "sw"
    ? `Orodhesha nyumba au hoteli yako NoLSAF upate nafasi ya kupokea wageni wa ${title}, ${where}. Kusema ndiyo hakukufungi. Anza hapa: ${link}`
    : `List your place on NoLSAF for a chance to host guests of ${title}, ${where}${/\d/.test(dates) ? `, ${dates}` : ""}. Saying yes does not bind you. Start here: ${link}`;
}
