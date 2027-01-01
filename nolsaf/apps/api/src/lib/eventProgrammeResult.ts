/**
 * What a sponsor may know (docs/SPONSORED_EVENTS_STRATEGY.md, phase 5): totals,
 * worked out from the records each time. Never an owner, a guest, a phone or an
 * account. A total that would show one owner's earnings is left out.
 */
import { settingsOf } from "./eventProgramme.js";
import { dayOf, payingSponsors } from "./eventProgrammeJoin.js";
import { roundMoney } from "./accommodationPayout.js";
import { type Deal, giftsOf } from "./eventDeals.js";
import { isOwnersPage } from "./salesEventCredit.js";
import type { Rank } from "./eventProgramme.js";

type Db = any;
/** Under this many owners, a total says what one of them earned. */
export const HIDE_UNDER = 3;
const phoneKey = (phone: unknown) => { const digits = String(phone ?? "").replace(/\D/g, ""); return digits.length >= 9 ? digits.slice(-9) : null; };

/** Payouts of joined places since they joined: what arrived on the event account, and what went to another one. */
export async function routePayouts(db: Db, rows: any[]): Promise<Array<{ joinId: number; ownerId: number; accountId: number; amount: number; paidAt: Date; event: boolean }>> {
  if (!rows.length) return [];
  const homes = new Map(rows.map((r) => [r.propertyId as number, r]));
  const from = new Date(Math.min(...rows.map((r) => new Date(r.joinedAt).getTime())));
  const claims: any[] = await db.invoice.findMany({ where: { ownerId: { in: [...new Set(rows.map((r) => r.ownerId))] }, booking: { propertyId: { in: [...homes.keys()] } }, invoiceNumber: { startsWith: "OINV-" } }, select: { id: true, booking: { select: { propertyId: true } } } });
  if (!claims.length) return [];
  const placeOf = new Map<number, number>(claims.map((c) => [c.id, c.booking.propertyId])), ids = [...placeOf.keys()];
  const parts: any[] = await db.payoutWithdrawalAllocation.findMany({ where: { invoiceId: { in: ids }, cancelledAt: null }, select: { challengeId: true, invoiceId: true, grossAmount: true, recoveryDeduction: true } });
  const sent: any[] = await db.disbursement.findMany({ where: { status: "PAID", paidAt: { gte: from }, OR: [{ sourceType: "OWNER_INVOICE", sourceId: { in: ids } }, ...(parts.length ? [{ sourceType: "OWNER_WITHDRAWAL", sourceId: { in: [...new Set(parts.map((p) => p.challengeId))] } }] : [])] }, select: { sourceType: true, sourceId: true, payoutAccountId: true, amount: true, paidAt: true } });
  return sent.flatMap((d) => {
    const lines = d.sourceType === "OWNER_INVOICE" ? [{ invoiceId: d.sourceId, amount: Number(d.amount) }] : parts.filter((p) => p.challengeId === d.sourceId).map((p) => ({ invoiceId: p.invoiceId, amount: Number(p.grossAmount) - Number(p.recoveryDeduction) }));
    return lines.flatMap(({ invoiceId, amount }) => {
      const row = homes.get(placeOf.get(invoiceId)!);
      if (!row || d.paidAt < row.joinedAt || !(amount > 0)) return [];
      // Money after the route ended goes to the usual account, as it should.
      if (row.endedAt && d.paidAt > row.endedAt && d.payoutAccountId !== row.payoutAccountId) return [];
      return [{ joinId: row.id as number, ownerId: row.ownerId as number, accountId: d.payoutAccountId as number, amount: roundMoney(amount), paidAt: d.paidAt as Date, event: d.payoutAccountId === row.payoutAccountId }];
    });
  });
}

export async function sponsorTotals(db: Db, programme: any, event: any) {
  const settings = settingsOf(programme.settings);
  const [sponsors, rows, orders, entries, used] = await Promise.all([
    db.eventProgrammeSponsor.findMany({ where: { programmeId: programme.id }, orderBy: { id: "asc" } }) as Promise<any[]>,
    db.eventProgrammeProperty.findMany({ where: { programmeId: programme.id, state: { in: ["JOINED", "ENDED"] } } }) as Promise<any[]>,
    db.eventOrder.findMany({ where: { programmeId: programme.id, state: "PAID" } }) as Promise<any[]>,
    db.eventEntry.findMany({ where: { programmeId: programme.id, state: "VALID" }, select: { orderId: true, fee: true } }) as Promise<any[]>,
    db.eventEntryScan.count({ where: { programmeId: programme.id } }) as Promise<number>,
  ]);
  const bookings: any[] = orders.length ? await db.booking.findMany({ where: { id: { in: orders.map((o) => o.bookingId) } }, select: { id: true, status: true, userId: true, guestPhone: true, property: { select: { owner: { select: { id: true, phone: true } } } } } }) : [];
  // A cancelled stay, or one an owner booked at their own place, is not something the event brought.
  const real = orders.filter((o) => {
    const b = bookings.find((x) => x.id === o.bookingId), owner = b?.property?.owner;
    return b && b.status !== "CANCELED" && b.userId !== owner?.id && !(phoneKey(b.guestPhone) && phoneKey(b.guestPhone) === phoneKey(owner?.phone));
  });
  const paid = await routePayouts(db, rows), signed = payingSponsors(sponsors), sum = (list: any[], of: (x: any) => number) => roundMoney(list.reduce((all, x) => all + of(x), 0));
  const contribution = sum(real, (o) => Number(o.contribution)), given = new Set(real.filter((o) => Number(o.contribution) > 0).map((o) => rows.find((r) => r.propertyId === o.propertyId)?.ownerId).filter(Boolean)).size;
  return {
    entries: entries.length, entryMoney: sum(entries, (e) => Number(e.fee)), collected: used, stays: real.length, nights: real.reduce((all, o) => all + o.eventNights, 0),
    places: rows.length, owners: new Set(rows.map((r) => r.ownerId)).size, rooms: rows.reduce((all, r) => all + r.rooms, 0),
    /** Null: so few owners that the total would show what one of them earned or gave. */
    contribution: contribution && given < HIDE_UNDER ? null : contribution, contributionTo: settings.contributionTo,
    paidThrough: signed.map((s) => {
      const mine = paid.filter((p) => p.event && rows.some((r) => r.id === p.joinId && r.provider === s.provider)), owners = new Set(mine.map((p) => p.ownerId)).size;
      return { sponsor: s.name as string, provider: s.provider as string, owners, amount: owners && owners < HIDE_UNDER ? null : sum(mine, (p) => p.amount) };
    }),
    firstDay: dayOf(event.startsOn), lastDay: dayOf(event.endsOn) ?? dayOf(event.startsOn),
  };
}
export type SponsorTotals = Awaited<ReturnType<typeof sponsorTotals>>;

const GOES_TO = { EVENT: "the event", CAUSE: "the good cause", NOLSAF: "NoLSAF" } as const;
const n = (value: number) => value.toLocaleString("en-US"), money = (value: number | null) => (value == null ? `Kept private, under ${HIDE_UNDER} owners` : `TSh ${n(Math.round(value))}`);
/** The figures that are sealed and printed. */
export const resultFigures = (t: SponsorTotals): Array<{ label: string; value: string }> => [
  { label: "Entries sold", value: n(t.entries) }, { label: "Entry money", value: money(t.entryMoney) }, { label: "Numbers collected", value: n(t.collected) },
  { label: "Stays booked", value: n(t.stays) }, { label: "Event nights", value: n(t.nights) }, { label: "Places that hosted", value: n(t.places) }, { label: "Owners", value: n(t.owners) },
  { label: `Given to ${GOES_TO[t.contributionTo]}`, value: money(t.contribution) }, ...t.paidThrough.map((p) => ({ label: `Paid to owners at ${p.sponsor}`.slice(0, 60), value: money(p.amount) })),
];

/** What each rank was promised. A partner always reads at least the short report and what went through it. */
const LEVEL: Record<Rank, "FULL" | "SHORT" | "NONE"> = { PLATINUM: "FULL", GOLD: "FULL", SILVER: "SHORT", BRONZE: "NONE", SUPPORTER: "NONE" };
export async function sponsorReport(db: Db, programme: any, event: any, deal: Deal) {
  const [totals, opens, gifts] = await Promise.all([
    sponsorTotals(db, programme, event), db.salesEventOpen.findMany({ where: { eventId: event.id, propertyId: null }, select: { visitId: true, partnerId: true } }) as Promise<any[]>, giftsOf(db, programme.id),
  ]);
  const level = deal.role && LEVEL[deal.rank] === "NONE" ? "SHORT" : LEVEL[deal.rank], full = level === "FULL", through = deal.role && deal.provider ? totals.paidThrough.find((p) => p.provider === deal.provider) ?? null : null;
  const report = {
    sponsor: deal.name, rank: deal.rank, partner: Boolean(deal.role), level, paid: { agreed: deal.cash, received: deal.received, goods: deal.goods, goodsWhat: deal.goodsWhat },
    /** People, not page loads. A look by an owner at the page for owners is not a visit. */
    visits: new Set(opens.filter((o) => !isOwnersPage(o.partnerId)).map((o) => o.visitId)).size, entries: totals.entries, stays: totals.stays, nights: totals.nights, places: totals.places, through,
    entryMoney: full ? totals.entryMoney : null, collected: full ? totals.collected : null, contributionTo: totals.contributionTo, contribution: full ? totals.contribution : null, given: full ? roundMoney(gifts.reduce((all, g) => all + g.amount, 0)) : null,
    firstDay: totals.firstDay, lastDay: totals.lastDay,
  };
  const figures = [
    { label: "Paid by the sponsor", value: money(deal.received) }, ...(deal.goods ? [{ label: "Goods, agreed value", value: money(deal.goods) }] : []),
    { label: "People who opened the event page", value: n(report.visits) }, { label: "Entries sold", value: n(report.entries) }, { label: "Stays booked", value: n(report.stays) }, { label: "Event nights", value: n(report.nights) }, { label: "Places that hosted", value: n(report.places) },
    ...(full ? [{ label: "Entry money", value: money(totals.entryMoney) }, { label: "Numbers collected", value: n(totals.collected) }, { label: `Given to ${GOES_TO[totals.contributionTo]}`, value: money(totals.contribution) }, { label: "Given to the community", value: money(report.given) }] : []),
    ...(through ? [{ label: `Paid to owners at ${through.sponsor}`.slice(0, 60), value: money(through.amount) }] : []),
  ];
  return { ...report, figures };
}
