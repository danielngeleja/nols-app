// apps/api/src/lib/paymentDesk.ts
//
// The money NoLSAF moves, in four lists: what came in, what must still be sent,
// what was sent, and money that belongs to nothing yet. Read only.

import { extractRecordedPayerAccount, maskPaymentAccount } from "./adminPaymentsView.js";
import { customerBookingReference } from "./customerBookingReference.js";

export const VIEWS = ["IN", "SEND", "SENT", "LOST"] as const;
export type View = (typeof VIEWS)[number];
export const KINDS = ["STAY", "TOUR", "GROUP", "LONG_STAY", "EVENT", "RIDE", "PLAN"] as const;
export type Kind = (typeof KINDS)[number] | "UNKNOWN";
export const PERIODS = ["all", "30", "7", "today"] as const;
export type Period = (typeof PERIODS)[number];

/** Payouts on their way. A failed one has gone back to its page and is counted apart. */
export const OPEN_PAYOUTS = ["REQUESTED", "APPROVED", "BATCHED", "AUTHORIZED", "SUBMITTED", "PROCESSING", "SECURITY_REVIEW"];
const DEAD_PAYOUTS = ["FAILED", "CANCELLED", "CANCELED", "REJECTED"];

/** Midnight in Tanzania, `days` full days back. */
export function periodStart(period: Period, now = Date.now()): Date | null {
  if (period === "all") return null;
  const EAT = 3 * 3_600_000, today = Math.floor((now + EAT) / 86_400_000) * 86_400_000 - EAT;
  return new Date(today - (period === "today" ? 0 : Number(period) - 1) * 86_400_000);
}

/** A payment with no stay, tour or group of its own. Long stays, venues, rides and NoLSAF plans are named inside it. */
export type Loose = { id: number; provider: string; tenancy: string | null; event: string | null; plan: string | null; ride?: unknown; dealt: string | null; status?: string };
/** A field saved as empty comes back as the word "null", which is not a name. */
const named = (value: unknown) => { const text = String(value ?? "").trim(); return text && text.toLowerCase() !== "null" ? text : null; };
export function kindOfLoose(row: Loose): Kind {
  if (named(row.tenancy)) return "LONG_STAY";
  if (named(row.event)) return "EVENT";
  if (named(row.ride)) return "RIDE";
  // The card provider refuses money it cannot place, so an unnamed card payment is a NoLSAF plan.
  if (named(row.plan) || row.provider === "CORALCOMMERCE") return "PLAN";
  return "UNKNOWN";
}

export async function loosePayments(db: any): Promise<Loose[]> {
  return db.$queryRaw`
    SELECT id, provider,
      JSON_UNQUOTE(JSON_EXTRACT(payload, '$.nolsafTenancyRef')) AS tenancy,
      JSON_UNQUOTE(JSON_EXTRACT(payload, '$.eventBookingRef')) AS event,
      JSON_UNQUOTE(JSON_EXTRACT(payload, '$.nrmsToken')) AS plan,
      JSON_UNQUOTE(JSON_EXTRACT(payload, '$.rideId')) AS ride,
      JSON_UNQUOTE(JSON_EXTRACT(payload, '$.dealt.at')) AS dealt
    FROM payment_events
    WHERE status = 'SUCCESS' AND invoiceId IS NULL AND tourBookingId IS NULL AND groupBookingId IS NULL
    ORDER BY id DESC LIMIT 5000`;
}
/** Money whose amount was wrong, so the booking was not settled. Small differences that were accepted are not here. */
async function heldPayments(db: any): Promise<number[]> {
  const rows: Array<{ id: number }> = await db.$queryRaw`
    SELECT id FROM payment_events
    WHERE JSON_UNQUOTE(JSON_EXTRACT(payload, '$.variance.outcome')) = 'held'
      AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(payload, '$.dealt.at')), 'null') = 'null'
    ORDER BY id DESC LIMIT 5000`;
  return rows.map((row) => Number(row.id));
}
/** The guest paid and the booking still says unpaid. The settling worker retries for half an hour; after that a person looks. */
const SETTLE_WAIT = 30 * 60_000;
async function stuckPayments(db: any, now: number): Promise<number[]> {
  const rows = await db.paymentEvent.findMany({
    where: { status: "SUCCESS", createdAt: { lt: new Date(now - SETTLE_WAIT) }, OR: [
      { invoice: { is: { status: { notIn: ["PAID", "CUSTOMER_PAID", "REFUNDED", "CANCELLED", "CANCELED"] } } } }, { tourBooking: { is: { paymentStatus: { notIn: ["PAID", "REFUNDED"] } } } }, { groupBooking: { is: { depositPaid: false } } },
    ] },
    select: { id: true, payload: true }, orderBy: { id: "desc" }, take: 1000,
  });
  return rows.filter((row: any) => !row.payload?.dealt?.at).map((row: any) => row.id);
}
export const lostOf = (loose: Loose[]) => loose.filter((row) => kindOfLoose(row) === "UNKNOWN" && !named(row.dealt)).map((row) => Number(row.id));

export async function countLost(db: any, now = Date.now()) {
  const [loose, held, stuck] = await Promise.all([loosePayments(db), heldPayments(db), stuckPayments(db, now)]);
  const unmatched = lostOf(loose);
  return { loose, unmatched, held, stuck, ids: [...new Set([...unmatched, ...held, ...stuck])] };
}

/** Owner claims an admin approved with no transfer behind them. One already being sent is never offered for payment by hand. */
export async function claimsToSend(db: any): Promise<number[]> {
  const claims: Array<{ id: number }> = await db.invoice.findMany({ where: { status: "APPROVED" }, select: { id: true }, orderBy: { id: "desc" }, take: 2000 });
  const moving = await claimsWithTransfer(db, claims.map((row) => row.id));
  return claims.map((row) => row.id).filter((id) => !moving.has(id));
}
export async function claimsWithTransfer(db: any, ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const live = { status: { notIn: DEAD_PAYOUTS } };
  const [direct, parts] = await Promise.all([
    db.disbursement.findMany({ where: { sourceType: "OWNER_INVOICE", sourceId: { in: ids }, ...live }, select: { sourceId: true } }),
    db.payoutWithdrawalAllocation.findMany({ where: { invoiceId: { in: ids } }, select: { invoiceId: true, challengeId: true } }),
  ]);
  const asked = [...new Set(parts.map((row: any) => row.challengeId))];
  const sent = asked.length ? await db.disbursement.findMany({ where: { sourceType: "OWNER_WITHDRAWAL", sourceId: { in: asked }, ...live }, select: { sourceId: true } }) : [];
  const going = new Set(sent.map((row: any) => row.sourceId));
  return new Set([...direct.map((row: any) => row.sourceId), ...parts.filter((row: any) => going.has(row.challengeId)).map((row: any) => row.invoiceId)]);
}

export type Sum = { count: number; money: Record<string, number> };
const sumOf = (parts: Array<{ count: number; currency?: string | null; amount: unknown }>): Sum => {
  const money: Record<string, number> = {};
  let count = 0;
  for (const part of parts) {
    count += part.count;
    const currency = String(part.currency || "TZS").trim().toUpperCase(), amount = Number(part.amount ?? 0) || 0;
    if (amount) money[currency] = (money[currency] ?? 0) + amount;
  }
  return { count, money };
};

export type DeskRow = {
  key: string; from: "PAYMENT" | "INVOICE" | "CLAIM" | "PAYOUT"; id: number; kind: Kind | string; who: string | null; what: string | null; at: Date;
  amount: number; currency: string; method: string | null; account: string | null; reference: string | null; providerReference: string | null; state: string;
  invoiceId: number | null; invoiceNumber: string | null; receiptNumber: string | null; owner: string | null; bookingRef: string | null;
  expected: number | null; maybe?: Array<{ who: string | null; what: string | null; bookingRef: string | null; reference: string | null }>;
};

const PERSON = { select: { name: true, fullName: true } }, PLACE = { select: { title: true } };
const nameOf = (person: any): string | null => person?.fullName || person?.name || null;
const INVOICE = { select: { id: true, invoiceNumber: true, receiptNumber: true, total: true, netPayable: true, status: true, paidAt: true, approvedAt: true, updatedAt: true, paymentMethod: true, paymentRef: true, payerPhone: true, checkoutSessionId: true, bookingId: true, owner: PERSON, booking: { select: { guestName: true, user: PERSON, property: PLACE } } } } as const;
const guestOf = (invoice: any) => invoice?.booking?.guestName || nameOf(invoice?.booking?.user);

type Head = { from: DeskRow["from"]; id: number; at: Date };
export type Ask = { view: View; period: Period; kind?: Kind | null; q: string; page: number; size: number };

export async function readDesk(db: any, ask: Ask, now = Date.now()) {
  const start = periodStart(ask.period, now), since = start ? { gte: start } : undefined, q = ask.q.trim();
  const [lost, claimIds] = await Promise.all([countLost(db, now), claimsToSend(db)]);

  // The four conditions, shared by the totals on the line and the list under it.
  const paid = { status: "SUCCESS", ...(since ? { createdAt: since } : {}) };
  /** Guest bills settled by hand: money with no message from a provider. */
  const byHand = { status: { in: ["PAID", "CUSTOMER_PAID"] }, OR: [{ invoiceNumber: null }, { NOT: { invoiceNumber: { startsWith: "OINV-" } } }], paymentEvents: { none: { status: "SUCCESS" } }, ...(since ? { paidAt: since } : {}) };
  const sent = { status: "PAID", ...(since ? { paidAt: since } : {}) };
  const sentByHand = { status: "PAID", invoiceNumber: { startsWith: "OINV-" }, paidBy: { not: null }, ...(since ? { paidAt: since } : {}) };
  const open = { status: { in: OPEN_PAYOUTS } }, claims = { id: { in: claimIds } }, stray = { id: { in: lost.ids } };

  const events = (where: object) => db.paymentEvent.groupBy({ by: ["currency"], where, _count: { _all: true }, _sum: { amount: true } });
  const payouts = (where: object) => db.disbursement.groupBy({ by: ["currency"], where, _count: { _all: true }, _sum: { amount: true } });
  const bills = (where: object, field: "total" | "netPayable") => db.invoice.aggregate({ where, _count: { _all: true }, _sum: { [field]: true } });
  const [cameIn, handIn, going, claimed, gone, handOut, strayed, failed, owed] = await Promise.all([
    events(paid), bills(byHand, "total"), payouts(open), bills(claims, "netPayable"), payouts(sent), bills(sentByHand, "netPayable"), events(stray),
    db.disbursement.count({ where: { status: "FAILED" } }),
    db.nrmsBillingStatement.aggregate({ where: { status: "PAYABLE" }, _count: { _all: true }, _sum: { amount: true } }),
  ]);
  const groups = (rows: any[]) => rows.map((row) => ({ count: row._count._all, currency: row.currency, amount: row._sum.amount }));
  const bill = (row: any, field: string) => ({ count: row._count._all, amount: row._sum[field] });
  const line: Record<View, Sum> = {
    IN: sumOf([...groups(cameIn), bill(handIn, "total")]), SEND: sumOf([...groups(going), bill(claimed, "netPayable")]),
    SENT: sumOf([...groups(gone), bill(handOut, "netPayable")]), LOST: sumOf(groups(strayed)),
  };

  const has = { contains: q };
  const guest = { OR: [{ guestName: has }, { user: { is: { name: has } } }, { user: { is: { fullName: has } } }, { property: { is: { title: has } } }] };
  const findBill = q ? { OR: [{ invoiceNumber: has }, { receiptNumber: has }, { paymentRef: has }, { owner: { is: { OR: [{ name: has }, { fullName: has }, { email: has }] } } }, { booking: { is: guest } }] } : {};
  const findPaid = q ? { OR: [{ eventId: has }, { provider: has }, { invoice: { is: findBill } }, { tourBooking: { is: { OR: [{ title: has }, { guestName: has }, { bookingCode: has }] } } }, { groupBooking: { is: { user: { is: { OR: [{ name: has }, { fullName: has }] } } } } }] } : {};
  const findSent = q ? { OR: [{ externalReferenceId: has }, { pgReferenceId: has }, { payoutAccount: { is: { accountName: has } } }] } : {};
  const isKind = (kind: Kind) => kind === "STAY" ? { invoiceId: { not: null } } : kind === "TOUR" ? { tourBookingId: { not: null } } : kind === "GROUP" ? { groupBookingId: { not: null } }
    : { id: { in: lost.loose.filter((row) => kindOfLoose(row) === kind).map((row) => Number(row.id)) } };
  const ofKind = ask.kind ? isKind(ask.kind) : {};
  // How many of each kind came in, for the small header over the list.
  const kinds = ask.view !== "IN" ? null : Object.fromEntries(await Promise.all(KINDS.map(async (kind) => {
    const [events, hand] = await Promise.all([db.paymentEvent.count({ where: { AND: [paid, isKind(kind)] } }), kind === "STAY" ? handIn._count._all : 0]);
    return [kind, events + hand];
  })));

  type Source = { from: DeskRow["from"]; model: any; where: object; by: string };
  const pay = (where: object): Source => ({ from: "PAYMENT", model: db.paymentEvent, where: { AND: [where, findPaid, ofKind] }, by: "createdAt" });
  const inv = (from: "INVOICE" | "CLAIM", where: object, by: string): Source => ({ from, model: db.invoice, where: { AND: [where, findBill] }, by });
  const out = (where: object, by: string): Source => ({ from: "PAYOUT", model: db.disbursement, where: { AND: [where, findSent] }, by });
  const sources: Source[] = ask.view === "IN" ? [pay(paid), ...(!ask.kind || ask.kind === "STAY" ? [inv("INVOICE", byHand, "paidAt")] : [])]
    : ask.view === "SEND" ? [inv("CLAIM", claims, "approvedAt"), out(open, "createdAt")]
    : ask.view === "SENT" ? [out(sent, "paidAt"), inv("CLAIM", sentByHand, "paidAt")] : [pay(stray)];
  // Waiting money: the longest wait first. Finished money: the latest first.
  const order = ask.view === "SEND" || ask.view === "LOST" ? "asc" : "desc", take = ask.page * ask.size;
  const found = await Promise.all(sources.map(async (one) => {
    const [rows, count] = await Promise.all([one.model.findMany({ where: one.where, orderBy: [{ [one.by]: order }, { id: order }], take, select: { id: true, [one.by]: true, updatedAt: true } }), one.model.count({ where: one.where })]);
    return { count, heads: rows.map((row: any): Head => ({ from: one.from, id: row.id, at: row[one.by] ?? row.updatedAt })) };
  }));
  const heads = found.flatMap((one) => one.heads).sort((a, b) => (order === "asc" ? 1 : -1) * (+a.at - +b.at) || b.id - a.id).slice(take - ask.size, take);
  const items = await describeRows(db, heads, lost, ask.view === "LOST");
  return { items, total: found.reduce((sum, one) => sum + one.count, 0), kinds, line, failed, owed: { count: owed._count._all, amount: Number(owed._sum.amount ?? 0) } };
}

async function describeRows(db: any, heads: Head[], lost: Awaited<ReturnType<typeof countLost>>, look: boolean): Promise<DeskRow[]> {
  const ids = (...from: Array<Head["from"]>) => heads.filter((head) => from.includes(head.from)).map((head) => head.id);
  const read = (model: any, list: number[], select: object) => (list.length ? model.findMany({ where: { id: { in: list } }, select }) : []);
  const [events, invoices, payouts] = await Promise.all([
    read(db.paymentEvent, ids("PAYMENT"), { id: true, provider: true, eventId: true, amount: true, currency: true, paymentChannel: true, phone: true, payload: true, createdAt: true, invoice: INVOICE,
      tourBooking: { select: { title: true, guestName: true, bookingCode: true, grossAmount: true } }, groupBooking: { select: { depositAmount: true, user: PERSON, confirmedProperty: PLACE } } }),
    read(db.invoice, ids("INVOICE", "CLAIM"), INVOICE.select),
    read(db.disbursement, ids("PAYOUT"), { id: true, sourceType: true, externalReferenceId: true, fspReferenceId: true, pgReferenceId: true, amount: true, currency: true, status: true, provider: true, bankName: true, operator: true, payoutAccount: { select: { accountName: true, accountNumber: true, provider: true } } }),
  ]) as any[][];

  // Long stays, venues and plans are named inside the payment, so their records are read by that name.
  const loose = new Map(lost.loose.map((row) => [Number(row.id), row])), mine = events.map((row) => loose.get(row.id)).filter(Boolean) as Loose[];
  const names = (field: "tenancy" | "event" | "plan") => [...new Set(mine.map((row) => named(row[field])).filter(Boolean))];
  const cards = events.filter((row) => loose.has(row.id) && row.provider === "CORALCOMMERCE").map((row) => row.eventId);
  const STATEMENT = { select: { account: { select: { property: PLACE, owner: PERSON } } } };
  const rideIds = [...new Set(mine.map((row) => Number(named(row.ride))).filter((id) => id > 0))];
  const [tenancies, halls, tokens, planCards, rides] = await Promise.all([
    names("tenancy").length ? db.tenancy.findMany({ where: { publicRef: { in: names("tenancy") } }, select: { publicRef: true, tenant: PERSON, property: PLACE } }) : [],
    names("event").length ? db.eventHireBooking.findMany({ where: { reference: { in: names("event") } }, select: { reference: true, clientName: true, request: { select: { property: PLACE } } } }) : [],
    names("plan").length ? db.nrmsServicePaymentToken.findMany({ where: { token: { in: names("plan") } }, select: { token: true, statement: STATEMENT } }) : [],
    cards.length ? db.nrmsServicePayment.findMany({ where: { providerRef: { in: cards } }, select: { providerRef: true, token: { select: { statement: STATEMENT } } } }) : [],
    rideIds.length ? db.transportBooking.findMany({ where: { id: { in: rideIds } }, select: { id: true, user: PERSON, property: PLACE } }) : [],
  ]) as any[][];

  const held = new Set(lost.held), num = (value: unknown) => Number(value ?? 0) || 0;
  const blank = { expected: null, invoiceId: null, invoiceNumber: null, receiptNumber: null, owner: null, bookingRef: null, account: null, reference: null, providerReference: null };
  const ofBill = (invoice: any) => ({ invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber, receiptNumber: invoice.receiptNumber, owner: nameOf(invoice.owner), bookingRef: customerBookingReference(invoice.bookingId) });
  const rows = await Promise.all(heads.map(async (head): Promise<DeskRow | null> => {
    if (head.from === "PAYOUT") {
      const row = payouts.find((one) => one.id === head.id);
      return row ? { ...blank, key: `P${row.id}`, from: "PAYOUT", id: row.id, kind: row.sourceType, who: row.payoutAccount?.accountName ?? null, what: null, at: head.at, amount: num(row.amount), currency: row.currency,
        method: row.payoutAccount?.provider || row.bankName || row.operator || null, account: maskPaymentAccount(row.payoutAccount?.accountNumber), reference: row.externalReferenceId, providerReference: row.fspReferenceId || row.pgReferenceId || null, state: row.status } : null;
    }
    if (head.from !== "PAYMENT") {
      const row = invoices.find((one) => one.id === head.id);
      if (!row) return null;
      const claim = head.from === "CLAIM";
      return { ...blank, ...ofBill(row), key: `I${row.id}`, from: head.from, id: row.id, kind: claim ? "OWNER_INVOICE" : "STAY", who: claim ? nameOf(row.owner) : guestOf(row), what: row.booking?.property?.title ?? null, at: head.at,
        amount: num(claim ? row.netPayable ?? row.total : row.total), currency: "TZS", method: row.paymentMethod, account: claim ? null : maskPaymentAccount(row.payerPhone), reference: row.paymentRef, state: claim && row.status !== "PAID" ? "TO_SEND" : "BY_HAND" };
    }
    const row = events.find((one) => one.id === head.id);
    if (!row) return null;
    const own = loose.get(row.id), kind: Kind = row.invoice ? "STAY" : row.tourBooking ? "TOUR" : row.groupBooking ? "GROUP" : own ? kindOfLoose(own) : "UNKNOWN";
    let who: string | null = null, what: string | null = null;
    if (row.invoice) { who = guestOf(row.invoice); what = row.invoice.booking?.property?.title ?? null; }
    else if (row.tourBooking) { who = row.tourBooking.guestName; what = row.tourBooking.title; }
    else if (row.groupBooking) { who = nameOf(row.groupBooking.user); what = row.groupBooking.confirmedProperty?.title ?? null; }
    else if (own) {
      const stay = tenancies.find((one) => one.publicRef === own.tenancy), hall = halls.find((one) => one.reference === own.event), ride = rides.find((one) => one.id === Number(named(own.ride)));
      const plan = (tokens.find((one) => one.token === own.plan) ?? planCards.find((one) => one.providerRef === row.eventId)?.token)?.statement?.account;
      who = stay ? nameOf(stay.tenant) : hall ? hall.clientName : ride ? nameOf(ride.user) : nameOf(plan?.owner); what = (stay?.property ?? hall?.request?.property ?? ride?.property ?? plan?.property)?.title ?? null;
    }
    const variance = row.payload?.variance, wrong = held.has(row.id), amount = num(row.amount);
    return { ...blank, ...(row.invoice ? ofBill(row.invoice) : {}), key: `E${row.id}`, from: "PAYMENT", id: row.id, kind, who, what, at: head.at, amount, currency: row.currency, method: row.paymentChannel || row.provider,
      account: maskPaymentAccount(extractRecordedPayerAccount(row.invoice ?? {}, row)), reference: row.invoice?.paymentRef ?? row.tourBooking?.bookingCode ?? null, providerReference: row.eventId, state: wrong ? "WRONG_AMOUNT" : kind === "UNKNOWN" ? "UNMATCHED" : lost.stuck.includes(row.id) ? "NOT_SETTLED" : "RECEIVED",
      expected: Number.isFinite(Number(variance?.expected)) && variance ? Number(variance.expected) : null, ...(look && kind === "UNKNOWN" ? { maybe: await likelyBills(db, amount, row.createdAt) } : {}) };
  }));
  return rows.filter(Boolean) as DeskRow[];
}

/** Unpaid bills of the same amount, made in the week before the money came. A hint for the admin, never a match. */
async function likelyBills(db: any, amount: number, at: Date) {
  const near = { gte: new Date(+at - 7 * 86_400_000), lte: new Date(+at + 3_600_000) }, same = { gte: amount - 1, lte: amount + 1 };
  const [bills, tours] = await Promise.all([
    db.invoice.findMany({ where: { status: { in: ["PENDING", "PROCESSING", "REQUESTED"] }, NOT: { invoiceNumber: { startsWith: "OINV-" } }, total: same, issuedAt: near }, take: 3, orderBy: { issuedAt: "desc" }, select: INVOICE.select }),
    db.tourBooking.findMany({ where: { paymentStatus: { not: "PAID" }, grossAmount: same, createdAt: near }, take: 2, orderBy: { createdAt: "desc" }, select: { title: true, guestName: true, bookingCode: true } }),
  ]);
  return [...bills.map((row: any) => ({ who: guestOf(row), what: row.booking?.property?.title ?? null, bookingRef: customerBookingReference(row.bookingId), reference: row.invoiceNumber })), ...tours.map((row: any) => ({ who: row.guestName, what: row.title, bookingRef: null, reference: row.bookingCode }))];
}
