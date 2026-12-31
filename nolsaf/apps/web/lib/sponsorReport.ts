/** What an event brought, as a sponsor may read it: totals only. No owner, guest, phone or account is in it. */
import type { Rank } from "./backers";
import { longDay, type PrintDetails } from "./eventReport";
import { type SheetLine, sheetHtml } from "./sponsorSheet";

export type SponsorResult = {
  title: string; dates: string; /** The event is finished, so the figures can be sealed. */ over: boolean;
  entries: number; entryMoney: number; collected: number; stays: number; nights: number; places: number; owners: number; rooms: number;
  /** Null when so few owners are in it that it would show what one of them gave or earned. */
  contribution: number | null; contributionTo: "EVENT" | "CAUSE" | "NOLSAF"; paidThrough: Array<{ sponsor: string; provider: string; owners: number; amount: number | null }>;
  firstDay: string | null; lastDay: string | null; sealTicket: string | null;
};
export const PRIVATE = "Private, under 3 owners";
export const GIVEN_TO = { EVENT: "Given to the event", CAUSE: "Given to the good cause", NOLSAF: "Given to NoLSAF" } as const;
const n = (value: number) => value.toLocaleString("en-US"), money = (value: number | null) => (value == null ? PRIVATE : `TSh ${n(Math.round(value))}`);

const daysOf = (r: { firstDay: string | null; lastDay: string | null }) => (!r.lastDay || r.lastDay === r.firstDay ? longDay(r.firstDay!) : `${longDay(r.firstDay!)} to ${longDay(r.lastDay)}`);
/** A figure kept private says why under its name, so the amount stays one word. */
const secret = (line: SheetLine & { value: number | null }) => (line.value == null ? { ...line, amount: "Private", note: "Fewer than 3 owners" } : line);
const owners = (count: number) => `${n(count)} ${count === 1 ? "owner" : "owners"} so far`;
/** An empty line says nothing, so it is left out. A private one stays. */
const some = (lines: Array<SheetLine & { value: number | null }>): SheetLine[] => lines.filter((l) => l.value !== 0).map(secret).map(({ value: _value, ...line }) => line);

/** The whole event, for all its sponsors together. */
export function sponsorReportHtml(r: SponsorResult, print: PrintDetails): string {
  const lines = some([
    { icon: "ticket", label: "Entry money", note: "For the organiser", amount: money(r.entryMoney), value: r.entryMoney },
    { icon: "flag", label: GIVEN_TO[r.contributionTo], note: "By owners, from event stays", amount: money(r.contribution), value: r.contribution },
    ...r.paidThrough.map((p) => ({ icon: "wallet" as const, label: `Paid to owners at ${p.sponsor}`, note: owners(p.owners), amount: money(p.amount), value: p.amount })),
  ]);
  return sheetHtml({
    title: r.title, days: daysOf(r), says: "What the event brought, for all its sponsors.",
    reach: [{ icon: "ticket", figure: n(r.entries), label: "entries sold", note: `${n(r.collected)} numbers collected` }, { icon: "bed", figure: n(r.stays), label: "stays", note: `${n(r.nights)} event nights` }, { icon: "home", figure: n(r.places), label: "places hosted", note: `${n(r.owners)} owners, ${n(r.rooms)} rooms` }],
    moved: lines.length ? { title: "Money that moved", lines } : null, community: null, audience: "NoLSAF and the sponsors of this event",
  }, print);
}

/** One sponsor's own report: what it paid, and what it got for it. */
export type OneSponsor = {
  title: string; dates: string; over: boolean; sponsor: string; rank: Rank; partner: boolean; level: "FULL" | "SHORT" | "NONE"; paid: { agreed: number; received: number; goods: number; goodsWhat: string | null };
  visits: number; entries: number; stays: number; nights: number; places: number; through: { sponsor: string; owners: number; amount: number | null } | null;
  /** Null in the short report. */
  entryMoney: number | null; collected: number | null; contribution: number | null; contributionTo: SponsorResult["contributionTo"]; given: number | null; firstDay: string | null; lastDay: string | null; sealTicket: string | null;
};
const WORD: Record<Rank, string> = { PLATINUM: "Platinum sponsor", GOLD: "Gold sponsor", SILVER: "Silver sponsor", BRONZE: "Bronze sponsor", SUPPORTER: "Supporter" };
const SHOWN: Record<Rank, string[]> = { PLATINUM: ["First on the event page", "On every ticket"], GOLD: ["On the event page", "On every ticket"], SILVER: ["On the event page"], BRONZE: ["On the event page"], SUPPORTER: ["On the event page"] };
/** `logo` is an address the print window can open by itself. */
export function oneSponsorHtml(r: OneSponsor, print: PrintDetails, logo: string | null = null): string {
  const lines = some([
    ...(r.through ? [{ icon: "wallet" as const, label: `Paid to owners at ${r.through.sponsor}`, note: owners(r.through.owners), amount: money(r.through.amount), value: r.through.amount }] : []),
    ...(r.entryMoney == null ? [] : [{ icon: "ticket" as const, label: "Entry money", note: "For the organiser", amount: money(r.entryMoney), value: r.entryMoney }]),
    // Null also means the short report, which leaves this out.
    ...(r.level === "FULL" ? [{ icon: "flag" as const, label: GIVEN_TO[r.contributionTo], note: "By owners, from event stays", amount: money(r.contribution), value: r.contribution }] : []),
  ]);
  return sheetHtml({
    title: r.title, days: daysOf(r), says: `What the event brought, for ${r.sponsor}.`, sponsor: { name: r.sponsor, logo, rank: r.rank, word: WORD[r.rank] },
    reach: [{ icon: "eye", figure: n(r.visits), label: "saw the event page", note: "each person counted once" }, { icon: "ticket", figure: n(r.entries), label: "entries sold", note: r.collected == null ? undefined : `${n(r.collected)} numbers collected` }, { icon: "bed", figure: n(r.stays), label: "stays", note: `${n(r.nights)} event nights` }, { icon: "home", figure: n(r.places), label: "places hosted", note: "the event's guests" }],
    gave: r.paid.agreed || r.paid.goods ? { received: money(r.paid.received), agreed: money(r.paid.agreed), percent: r.paid.agreed ? (r.paid.received / r.paid.agreed) * 100 : 0, goods: r.paid.goods ? { what: r.paid.goodsWhat ?? "Goods", value: money(r.paid.goods) } : null } : undefined,
    shown: SHOWN[r.rank], moved: lines.length ? { title: "Money that moved", lines } : null,
    community: r.given ? { figure: money(r.given), text: "went to the community because of this event" } : null, audience: `NoLSAF and ${r.sponsor}`,
  }, print);
}
