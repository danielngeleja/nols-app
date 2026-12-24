import { prisma } from "@nolsaf/prisma";
import { BASE_CURRENCY, getFxRates } from "../lib/fx.js";
import { LONG_STAY_FIGURE_FIELDS, longStayRevenueFigures } from "../lib/longStay/revenueFigures.js";
import { dayEdge, eatDayKey, eatDayLabels, guestMoneyInvoices } from "./adminStats.js";

/** Everything NoLSAF earns from, the same seven streams as lib/financeOverview and the revenue ledger. */
export const MONEY_SOURCES = ["stays", "tours", "transport", "groupStays", "longStays", "eventHire", "plans"] as const;
export type MoneySource = (typeof MONEY_SOURCES)[number];
type Amounts = Record<MoneySource, number>;
/** `paid`: what customers paid NoLSAF. `income`: the part NoLSAF keeps. Both in TZS. */
export type Money = { paid: Amounts; income: Amounts };

const none = (): Amounts => Object.fromEntries(MONEY_SOURCES.map((key) => [key, 0])) as Amounts;
const n = (value: unknown) => Number(value ?? 0) || 0;

const PLACE = { select: { id: true, title: true } } as const;
/** One time NoLSAF earned, in TZS. `own` is set when it was paid in another currency. */
type Moment = { source: MoneySource; at: Date; paid: number; income: number; own?: { currency: string; paid: number; income: number }; property?: { id: number; title: string } | null };

/**
 * The one list behind every income figure: the management reports and the admin
 * home. Each source counts when the revenue ledger recognizes it: stays, tours
 * and plans when paid, trips when the driver's share is fixed, group stays at
 * the deposit, long stays at move-in (or a cancellation that keeps fees),
 * venues once settled.
 */
async function moneyMoments(start: Date, end: Date): Promise<Moment[]> {
  const window = { gte: start, lte: end };
  const [invoices, tours, trips, groups, tenancies, events, plans, fx] = await Promise.all([
    guestMoneyInvoices(start, end),
    prisma.tourBooking.findMany({ where: { paymentStatus: "PAID", paidAt: window }, select: { grossAmount: true, commissionAmount: true, currency: true, fxTzsPerUnit: true, paidAt: true } }),
    prisma.transportPayout.findMany({ where: { booking: { paymentStatus: "PAID" }, createdAt: window }, select: { grossAmount: true, commissionAmount: true, currency: true, createdAt: true } }),
    prisma.groupBooking.findMany({ where: { depositPaid: true, depositPaidAt: window }, select: { totalAmount: true, ownerAmount: true, depositAmount: true, paymentMode: true, currency: true, depositPaidAt: true, confirmedProperty: PLACE } }),
    prisma.tenancy.findMany({ where: { paidAt: { not: null }, OR: [{ moveInConfirmedAt: window }, { cancelledAt: window }] }, select: { ...LONG_STAY_FIGURE_FIELDS, property: PLACE } }),
    prisma.eventHireBooking
      .findMany({ where: { settlementPreparedAt: window, status: "COMPLETED", paidAt: { not: null } }, select: { total: true, deposit: true, fee: true, currency: true, settlementPreparedAt: true, request: { select: { property: PLACE } } } })
      // Event hire may not be migrated on this database yet: then it has earned nothing.
      .catch((err: any) => { if (["P2021", "P2022"].includes(err?.code)) return []; throw err; }),
    prisma.nrmsServicePayment.findMany({ where: { status: { in: ["VERIFIED", "MANUALLY_VERIFIED"] }, verifiedAt: window }, select: { amount: true, currency: true, verifiedAt: true, token: { select: { statement: { select: { account: { select: { property: PLACE } } } } } } } }),
    getFxRates(),
  ]);

  const moments: Moment[] = [];
  const add = (source: MoneySource, at: Date | null, paid: number, income: number, currency?: string | null, more: { frozen?: unknown; property?: Moment["property"] } = {}) => {
    if (!at || at < start || at > end) return;
    const code = String(currency || BASE_CURRENCY).toUpperCase(), foreign = code !== BASE_CURRENCY;
    const rate = foreign ? n(more.frozen) || fx.tzsPerUnit[code] || 1 : 1;
    moments.push({ source, at, paid: paid * rate, income: income * rate, own: foreign ? { currency: code, paid, income } : undefined, property: more.property });
  };

  for (const row of invoices) add("stays", row.paidAt ?? row.issuedAt, n(row.total), n(row.commissionAmount), null, { property: row.booking?.property });
  for (const row of tours) add("tours", row.paidAt, n(row.grossAmount), n(row.commissionAmount), row.currency, { frozen: row.fxTzsPerUnit });
  for (const row of trips) add("transport", row.createdAt, n(row.grossAmount), n(row.commissionAmount), row.currency);
  for (const row of groups) {
    const income = Math.max(0, n(row.totalAmount) - n(row.ownerAmount));
    // With a deposit, the group pays the rest to the owner directly; it never reaches NoLSAF.
    add("groupStays", row.depositPaidAt, row.paymentMode === "DEPOSIT" ? Math.max(n(row.depositAmount), income) : n(row.totalAmount), income, row.currency, { property: row.confirmedProperty });
  }
  for (const row of tenancies) {
    const figures = longStayRevenueFigures(row);
    if (figures) add("longStays", figures.at, figures.gross, figures.commission, figures.currency, { property: row.property });
  }
  // The security deposit goes back to the client, so it is not part of the price.
  for (const row of events) add("eventHire", row.settlementPreparedAt, n(row.total) - n(row.deposit), n(row.fee), row.currency, { property: row.request?.property });
  for (const row of plans) add("plans", row.verifiedAt, n(row.amount), n(row.amount), row.currency, { property: row.token?.statement?.account?.property });

  return moments;
}

/** What customers paid and what NoLSAF earned, per EAT day, both days included. */
export async function getMoney(from: string, to: string) {
  const start = dayEdge(from, "start"), end = dayEdge(to, "end");
  const byDay = new Map(eatDayLabels(start, end).map((day) => [day, { paid: none(), income: none() }]));
  const totals: Money = { paid: none(), income: none() };
  const abroad: Record<string, { paid: number; income: number }> = {};
  for (const moment of await moneyMoments(start, end)) {
    for (const sum of [byDay.get(eatDayKey(moment.at)), totals]) {
      if (!sum) continue;
      sum.paid[moment.source] += moment.paid;
      sum.income[moment.source] += moment.income;
    }
    if (moment.source === "tours" && moment.own) {
      const own = (abroad[moment.own.currency] ??= { paid: 0, income: 0 });
      own.paid += moment.own.paid;
      own.income += moment.own.income;
    }
  }
  return { days: [...byDay].map(([day, money]) => ({ day, ...money })), totals, toursAbroad: Object.entries(abroad).map(([currency, sums]) => ({ currency, ...sums })) };
}

export type IncomeInterval = "hour" | "day" | "month";
/** EAT label of a step: 2026-12, 2026-12-24 or 2026-12-24 21:00. */
function stepLabel(at: Date, interval: IncomeInterval): string {
  const iso = new Date(at.getTime() + 3 * 3_600_000).toISOString();
  return interval === "hour" ? `${iso.slice(0, 10)} ${iso.slice(11, 13)}:00` : iso.slice(0, interval === "month" ? 7 : 10);
}

/** NoLSAF's income per hour, day or month, by source. Steps that earned nothing are left out. */
export async function getIncomeSteps(start: Date, end: Date, interval: IncomeInterval) {
  const steps = new Map<string, Amounts>();
  for (const { source, at, income } of await moneyMoments(start, end)) {
    if (!income) continue;
    const label = stepLabel(at, interval), sum = steps.get(label) ?? none();
    sum[source] += income;
    steps.set(label, sum);
  }
  return [...steps].map(([label, income]) => ({ label, income })).sort((a, b) => a.label.localeCompare(b.label));
}

/** The properties that earned NoLSAF most since the start. Tours and trips belong to no listed property. */
export async function getIncomeByProperty(top: number) {
  const places = new Map<number, { label: string; income: Amounts; total: number }>();
  for (const { source, income, property } of await moneyMoments(new Date(0), new Date())) {
    if (!income || !property || source === "transport") continue;
    const place = places.get(property.id) ?? { label: property.title, income: none(), total: 0 };
    place.income[source] += income;
    place.total += income;
    places.set(property.id, place);
  }
  return [...places.values()].sort((a, b) => b.total - a.total).slice(0, top).map(({ label, income }) => ({ label, income }));
}
