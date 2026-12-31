/** A sponsored event programme as admins see it (docs/SPONSORED_EVENTS_STRATEGY.md). Money figures here are what could be, never what was paid. */
export type Settings = {
  organiser: { kind: "PARTNER" | "NOLSAF"; name: string | null; contact: string | null };
  routeMonths: number; entryFee: number | null; entries: number | null; entryOnly: number | null; contributionTo: "EVENT" | "CAUSE" | "NOLSAF";
  levels: number[]; rooms: number; partnerBonus: number | null; wanted: number; ownersToOpen: number; refundDays: number; nameDays: number;
  /** The least money for each rank, and the part of NoLSAF's own income that goes to the community. */
  ranks: Record<"PLATINUM" | "GOLD" | "SILVER" | "BRONZE", number>; communityPercent: number;
};
export type Role = "TITLE" | "BANK" | "WALLET";
export type Sponsor = { name: string; role: Role; provider: string | null; signedOn: string | null; endsOn: string | null; /** Its number. One recorded with a PDF has none. */ contract: string | null; hasFile: boolean };
export type State = "INVITED" | "INTERESTED" | "DECLINED" | "GONE" | "JOINED" | "REMOVED";
export type Host = { ref: string; title: string; type: string; area: string | null; city: string | null; owner: string | null; state: State; rooms: number | null; percent: number | null; price: number | null; partner: string | null; askedAt?: string | null; answeredAt: string | null; photo?: string | null; paidTo: string | null; until: string | null; oldDates: boolean };
export type Status = "PREPARING" | "INVITING" | "JOINING" | "SELLING" | "CLOSED";
/** What must be true before owners can join. */
export type Check = { key: string; label: string; done: boolean };
export type Programme = {
  open: boolean; stopped: string | null;
  programme: { key: string; title: string; status: Status; settings: Settings; invitedAt: string | null; joinBy: string | null; sellingAt: string | null };
  /** Owners can accept the terms today. */
  joining: boolean; checks: Check[]; firstDay: string | null; lastDay?: string | null;
  event: { key: string; name: string; dates: string; where: string; over: boolean };
  cities: Array<{ slug: string; region: string; venue: string | null; radiusKm: number }>;
  sponsors: Sponsor[]; owners: Host[];
};
/** What is sold. Each kind of money stays on its own. */
export type Sales = {
  entries: { all: number | null; sold: number; waiting: number; left: number | null; owed: number; refunded: number }; stays: { booked: number; supporters: number; nights: number; cancelled: number };
  money: { entries: number; owed: number; refunded: number; contribution: number; owners: number; commission: number; transport: number }; goesTo: { entries: string | null; contribution: "EVENT" | "CAUSE" | "NOLSAF" };
  fee: number | null; joined: number; checks: Check[]; over: boolean; permits: { at: string; hasFile: boolean } | null; sellingAt: string | null; calledOff: { at: string; reason: string | null } | null;
};
export type Listed = { key: string; /** Its event's key. */ event: string; title: string; status: Status; dates: string; where: string; hosts: number; joined: number; /** Signed ones only. */ sponsors: string[]; wanted: number;
  firstDay: string | null; lastDay: string | null; over: boolean; joinBy: string | null; /** Places that must join before tickets open. */ needed: number; community: number;
  partners: Array<{ name: string; provider: string | null; logo: string | null }>; /** Signed sponsors without a role. */ others: number; money: { promised: number; received: number; late: number } | null; entries: { all: number | null; sold: number };
  /** What it waits for, and the page where that is done ("event": the event's own page). */ todo: Array<{ key: string; label: string; page: string }>;
};
export type List = { open: boolean; programmes: Listed[]; events: Array<{ key: string; name: string; dates: string; where: string }> };

export const PROVIDERS: Record<"BANK" | "WALLET", Array<[string, string]>> = {
  BANK: [["CRDB", "CRDB Bank"], ["NMB", "NMB Bank"], ["NBC", "NBC Bank"]],
  WALLET: [["yas", "Mixx by Yas"], ["mpesa", "M-Pesa"], ["airtel", "Airtel Money"], ["halopesa", "HaloPesa"]],
};
export const ROLE: Record<Role, { label: string; note: string }> = {
  TITLE: { label: "Main sponsor", note: "A company whose name joins the event's name" },
  BANK: { label: "Bank", note: "Owners can be paid into this bank" },
  WALLET: { label: "Wallet", note: "Owners can be paid into this wallet" },
};
export { LOGO } from "../../../../../../lib/backers";
/** The day a moment fell on, in Tanzania. */
export const eatDay = (moment: string) => new Date(moment).toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" });
export function ago(day: string, today = eatDay(new Date().toISOString())): string {
  const days = daysApart(day, today);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : days < 14 ? `${days} days ago` : `on ${inWords(day)}`;
}
/** Wards are kept in capitals. Read as names, they are calmer. */
export const proper = (text: string) => (text === text.toUpperCase() ? text.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()).replace(/\bEs\b/g, "es") : text);
export const n = (value: number) => value.toLocaleString("en-US");
export const tsh = (value: number) => `TSh ${n(Math.round(value))}`;
export const inWords = (day: string | null) => (day ? new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : "");
export const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const daysApart = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
export const sameWords = (a: string, b: string) => { const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(); return Boolean(plain(a)) && plain(a) === plain(b); };
/** The same day some months later, or the last day of a shorter month. */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number), last = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last))).toISOString().slice(0, 10);
}
/** A bank or wallet the title names before its contract is signed. The API refuses such a title too. */
export function brandIn(title: string, sponsors: Sponsor[]): string | null {
  const said = ` ${title.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `, signed = sponsors.filter((s) => s.signedOn).map((s) => `${s.name} ${s.provider ?? ""}`.toLowerCase()).join(" ");
  return [["CRDB", "crdb"], ["NMB", "nmb"], ["NBC", "nbc"], ["Yas", "yas"], ["M-Pesa", "mpesa"], ["M-Pesa", "m pesa"], ["Airtel", "airtel"], ["HaloPesa", "halopesa"]].find(([, word]) => said.includes(` ${word} `) && !signed.includes(word))?.[0] ?? null;
}
export const places = (value: number) => `${n(value)} ${value === 1 ? "place" : "places"}`;

/** What the owners who said yes add up to. The night's value counts only places whose price is known. */
export function totals(owners: Host[], lowest: number) {
  const hosts = owners.filter((o) => o.state === "INTERESTED" || o.state === "JOINED");
  const areas = new Map<string, { area: string; places: number; rooms: number }>();
  let rooms = 0, night = 0, given = 0, unpriced = 0, undecided = 0;
  for (const host of hosts) {
    const count = host.rooms ?? 0, area = proper(host.area ?? host.city ?? "Elsewhere"), line = areas.get(area) ?? { area, places: 0, rooms: 0 };
    line.places += 1; line.rooms += count; areas.set(area, line); rooms += count; if (host.percent == null) undecided += 1;
    // An owner who has not decided is counted at the lowest percent.
    if (host.price) { night += host.price * count; given += (host.price * count * (host.percent ?? lowest)) / 100; } else unpriced += 1;
  }
  return { hosts: hosts.length, joined: hosts.filter((h) => h.state === "JOINED").length, asked: owners.filter((o) => o.state === "INVITED").length, no: owners.filter((o) => o.state === "DECLINED").length, rooms, night, given, unpriced, undecided, areas: [...areas.values()].sort((a, b) => b.rooms - a.rooms) };
}

/** From the night before the first day to the night of the last, as in the owners' terms. */
export const eventNightsOf = ({ firstDay, lastDay }: Pick<Programme, "firstDay" | "lastDay">) => (firstDay ? daysApart(firstDay, lastDay ?? firstDay) + 2 : null);
export const roomsIn = (count: number) => `${n(count)} ${count === 1 ? "room" : "rooms"}`;
/** Words to take to a sponsor: totals only, no owner and no property by name. */
export function meetingWords(data: Programme): string {
  const { programme, event } = data, t = totals(data.owners, programme.settings.levels[0]), nights = eventNightsOf(data);
  return [
    `${programme.title}, ${event.where}, ${event.dates}.`,
    `${places(t.hosts)} ${t.hosts === 1 ? "wants" : "want"} to host, with ${roomsIn(t.rooms)}.`,
    t.night ? `When full, these rooms are worth ${tsh(t.night)} a night at the owners' own prices${nights ? `, and ${tsh(t.night * nights)} for the ${nights} event nights` : ""}.` : "",
    t.areas.length ? `Where they are: ${t.areas.slice(0, 8).map((a) => `${a.area} (${roomsIn(a.rooms)})`).join(", ")}${t.areas.length > 8 ? ` and ${t.areas.length - 8} more areas` : ""}.` : "",
    t.joined ? `${places(t.joined)} of these ${t.joined === 1 ? "has" : "have"} accepted the terms. The others said they would like to host.` : "These owners said they would like to host. They have not signed anything yet.",
  ].filter(Boolean).join("\n");
}
