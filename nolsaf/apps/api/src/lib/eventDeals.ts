/**
 * What sponsors pay an event and what NoLSAF gives to the community because of
 * it (docs/SPONSORED_EVENTS_STRATEGY.md, section 13). Money counts only when
 * finance recorded it with its bank reference. Goods are shown apart and are
 * never added to money. Nothing here names a sponsor before it has signed.
 */
import { z } from "zod";
import { RANKS, type ProgrammeSettings, type Rank, rivalOf, settingsOf } from "./eventProgramme.js";
import { dayOf } from "./eventProgrammeJoin.js";
import { salesFigures } from "./eventProgrammeSell.js";
import { roundMoney } from "./accommodationPayout.js";
import { eventTablesMissing } from "./salesEventCredit.js";
import { todayEat } from "./salesEvents.js";

type Db = any;
/** Sponsor money that arrived, for Finance. A day in Tanzania, compared as a day. */
export async function sponsorReceipts(db: Db, within?: { gte?: Date; lte?: Date }): Promise<Array<{ id: number; amount: number }>> {
  if (!db.eventDealStep) return [];
  const day = (at?: Date) => (at ? new Date(`${new Date(at.getTime() + 10_800_000).toISOString().slice(0, 10)}T00:00:00.000Z`) : undefined);
  try {
    const rows: any[] = await db.eventDealStep.findMany({ where: { voidedAt: null, receivedOn: within ? { not: null, gte: day(within.gte), lte: day(within.lte) } : { not: null } }, select: { id: true, amount: true } });
    return rows.map((r) => ({ id: r.id, amount: Number(r.amount) }));
  } catch (error) { if (eventTablesMissing(error)) return []; throw error; }
}

export const rankOf = (cash: number, ranks: ProgrammeSettings["ranks"]): Rank => RANKS.find((rank) => cash >= ranks[rank]) ?? "SUPPORTER";
const HEIGHT: Record<Rank, number> = { PLATINUM: 0, GOLD: 1, SILVER: 2, BRONZE: 3, SUPPORTER: 4 };
/** One payment is counted once, however its reference is typed. */
export const referenceKeyOf = (reference: string) => reference.toUpperCase().replace(/[^A-Z0-9]+/g, "");

/** Sponsors' logos come from our own store only, never from an address someone typed. */
export function isSponsorLogo(value: string, cloudName = process.env.CLOUDINARY_CLOUD_NAME || ""): boolean {
  try { const url = new URL(value); return Boolean(cloudName) && url.protocol === "https:" && url.hostname === "res.cloudinary.com" && url.pathname.startsWith(`/${cloudName}/image/upload/`) && url.pathname.includes("/event-sponsors/"); } catch { return false; }
}

const NUMBER = "no:";
/** What a contract is called on its first page: "CRDB/2027/014". The paper itself stays in NoLSAF's own files. */
export const contractNumber = z.string().transform((v) => v.trim().replace(/\s+/g, " ").toUpperCase()).pipe(z.string().regex(/^[A-Z0-9][A-Z0-9 ./_-]{2,59}$/));
/** Kept in contractFile. Contracts recorded before the number was asked for have the address of their PDF there. */
export const keptNumber = (number: string) => `${NUMBER}${number}`;
export const numberOf = (kept: string | null | undefined): string | null => (kept?.startsWith(NUMBER) ? kept.slice(NUMBER.length) : null);
export const pdfOf = (kept: string | null | undefined): string | null => (kept && !numberOf(kept) ? kept : null);

export type Step = { id: number; label: string; amount: number; dueOn: string; receivedOn: string | null; reference: string | null; late: boolean };
export type Deal = {
  id: number; role: string | null; name: string; provider: string | null; cash: number; goods: number; goodsWhat: string | null; logo: string | null; rank: Rank; signedOn: string | null; contract: string | null; hasFile: boolean; ended: string | null;
  rival: string | null; steps: Step[]; received: number; late: number;
};

/** Every deal of these programmes, with its steps and rank. Partners take their name and signature from the partner record. */
export async function dealsOf(db: Db, programmes: any[], today = todayEat()): Promise<Map<number, Deal[]>> {
  const out = new Map<number, Deal[]>(programmes.map((p) => [p.id, []]));
  if (!programmes.length || !db.eventProgrammeDeal) return out;
  const ids = programmes.map((p) => p.id), where = { programmeId: { in: ids } };
  try {
    const [deals, steps, partners]: any[][] = await Promise.all([
      db.eventProgrammeDeal.findMany({ where, orderBy: { id: "asc" } }), db.eventDealStep.findMany({ where: { ...where, voidedAt: null }, orderBy: [{ dueOn: "asc" }, { id: "asc" }] }), db.eventProgrammeSponsor.findMany({ where }),
    ]);
    for (const programme of programmes) {
      const { ranks } = settingsOf(programme.settings), signers = partners.filter((p) => p.programmeId === programme.id), mine = deals.filter((d) => d.programmeId === programme.id).flatMap((d): Deal[] => {
        const partner = d.role ? signers.find((p) => p.role === d.role) : null;
        // A partner taken off or replaced before signing leaves nothing to show, unless it paid.
        const paid = steps.some((s) => s.dealId === d.id && s.receivedOn);
        if (d.role && partner?.name !== d.name && !paid) return [];
        const cash = Number(d.cash), signedOn = dayOf(d.role ? partner?.signedOn : d.signedOn), ended = dayOf(d.endedAt);
        const lines = steps.filter((s) => s.dealId === d.id).map((s): Step => ({ id: s.id, label: s.label, amount: Number(s.amount), dueOn: dayOf(s.dueOn)!, receivedOn: dayOf(s.receivedOn), reference: s.reference, late: Boolean(signedOn && !ended && !s.receivedOn && dayOf(s.dueOn)! < today) }));
        const sum = (of: Step[]) => roundMoney(of.reduce((all, s) => all + s.amount, 0));
        return [{
          id: d.id, role: d.role, name: partner?.name ?? d.name, provider: partner?.provider ?? null, cash, goods: Number(d.goods), goodsWhat: d.goodsWhat, logo: d.logoUrl, rank: rankOf(cash, ranks), signedOn, contract: numberOf(d.role ? partner?.contractFile : d.contractFile), hasFile: Boolean(pdfOf(d.role ? partner?.contractFile : d.contractFile)), ended,
          rival: d.role || ended ? null : rivalOf(d.name, signers), steps: lines, received: sum(lines.filter((s) => s.receivedOn)), late: sum(lines.filter((s) => s.late)),
        }];
      });
      out.set(programme.id, mine.sort((a, b) => Number(Boolean(a.ended)) - Number(Boolean(b.ended)) || HEIGHT[a.rank] - HEIGHT[b.rank] || Number(!a.role) - Number(!b.role) || b.cash - a.cash || a.id - b.id));
    }
    return out;
  } catch (error) { if (eventTablesMissing(error)) return out; throw error; }
}

/** The money of some deals. Promised is what signed sponsors owe or paid; one who left counts only what it paid. */
export function dealMoney(deals: Deal[]) {
  const add = (of: (d: Deal) => number) => roundMoney(deals.reduce((all, d) => all + of(d), 0));
  return {
    promised: add((d) => (d.ended ? d.received : d.signedOn ? d.cash : 0)), received: add((d) => d.received), late: add((d) => d.late), goods: add((d) => (d.signedOn && !d.ended ? d.goods : 0)),
    talking: add((d) => (!d.signedOn && !d.ended ? d.cash : 0)),
  };
}

/** What guests see of a sponsor: its name, rank and logo. Never an amount, and never before it signed. */
export type Backer = { name: string; rank: Rank | null; partner: boolean; provider: string | null; logo: string | null };
export async function backersOf(db: Db, programme: any, signed?: any[]): Promise<Backer[]> {
  const partners: any[] = signed ?? await db.eventProgrammeSponsor.findMany({ where: { programmeId: programme.id, signedOn: { not: null } }, orderBy: { id: "asc" } });
  const deals = ((await dealsOf(db, [programme])).get(programme.id) ?? []).filter((d) => d.signedOn && !d.ended);
  const without = partners.filter((p) => !deals.some((d) => d.role === p.role)).map((p): Backer => ({ name: p.name, rank: null, partner: true, provider: p.provider ?? null, logo: null }));
  // A partner whose value is not written yet still stands with the highest: its duties are signed.
  const all = [...without, ...deals.map((d): Backer => ({ name: d.name, rank: d.rank, partner: Boolean(d.role), provider: d.provider, logo: d.logo }))];
  const height = (b: Backer) => (b.rank ? HEIGHT[b.rank] : 0.5);
  // One company can be the main sponsor and the bank: it is shown once, at its highest.
  return all.sort((a, b) => height(a) - height(b) || Number(b.partner) - Number(a.partner)).reduce<Backer[]>((out, b) => {
    const same = out.find((o) => o.name.toLowerCase() === b.name.toLowerCase());
    if (!same) return [...out, { ...b }];
    same.logo ??= b.logo; same.provider ??= b.provider; same.rank ??= b.rank; same.partner ||= b.partner;
    return out;
  }, []);
}

/** NoLSAF's own income from a programme, line by line, and what of it goes to the community. */
export async function communityOf(db: Db, programme: any, deals: Deal[]) {
  const settings = settingsOf(programme.settings), figures = programme.sellingAt ? (await salesFigures(db, programme)).money : null;
  const income = {
    sponsors: dealMoney(deals).received, commission: figures?.commission ?? 0,
    owners: settings.contributionTo === "NOLSAF" ? figures?.contribution ?? 0 : 0, entries: settings.organiser.kind === "NOLSAF" ? figures?.entries ?? 0 : 0,
  };
  const gifts = await giftsOf(db, programme.id), total = roundMoney(Object.values(income).reduce((all, x) => all + x, 0)), given = (source: string) => roundMoney(gifts.filter((g) => g.source === source).reduce((all, g) => all + g.amount, 0));
  const pot = (due: number, source: string) => { const out = given(source); return { due, given: out, left: Math.max(0, roundMoney(due - out)) }; };
  return {
    percent: settings.communityPercent, income: { ...income, total }, share: pot(Math.round((total * settings.communityPercent) / 100), "SHARE"),
    /** Promised by owners to a good cause: it goes there whole, on top of NoLSAF's share. */
    cause: settings.contributionTo === "CAUSE" ? pot(figures?.contribution ?? 0, "CAUSE") : null, gifts,
  };
}
export type Gift = { id: number; source: string; organisation: string; purpose: string; amount: number; givenOn: string; reference: string; hasFile: boolean };
export async function giftsOf(db: Db, programmeId: number): Promise<Gift[]> {
  if (!db.eventCommunityGift) return [];
  try {
    const rows: any[] = await db.eventCommunityGift.findMany({ where: { programmeId, voidedAt: null }, orderBy: [{ givenOn: "desc" }, { id: "desc" }], take: 500 });
    return rows.map((g) => ({ id: g.id, source: g.source, organisation: g.organisation, purpose: g.purpose, amount: Number(g.amount), givenOn: dayOf(g.givenOn)!, reference: g.reference, hasFile: Boolean(g.receiptFile) }));
  } catch (error) { if (eventTablesMissing(error)) return []; throw error; }
}

/** What an event page says about giving: the percent from the day tickets open, then what was given, to whom. */
export async function givingFor(db: Db, eventId: number): Promise<{ percent: number; given: Array<Pick<Gift, "organisation" | "purpose" | "amount" | "givenOn">> } | null> {
  if (!db.eventProgramme) return null;
  try {
    const programme = await db.eventProgramme.findFirst({ where: { eventId, sellingAt: { not: null } } });
    if (!programme) return null;
    const { communityPercent: percent } = settingsOf(programme.settings), gifts = await giftsOf(db, programme.id);
    return percent || gifts.length ? { percent: programme.calledOffAt ? 0 : percent, given: gifts.slice(0, 6).map(({ organisation, purpose, amount, givenOn }) => ({ organisation, purpose, amount, givenOn })) } : null;
  } catch (error) { if (eventTablesMissing(error)) return null; throw error; }
}
