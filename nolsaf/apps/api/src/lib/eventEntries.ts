/**
 * Entries of a sponsored event, sold together with a stay
 * (docs/SPONSORED_EVENTS_STRATEGY.md, phase 3).
 *
 * Entry money lives in `event_order`, beside the booking. booking.totalAmount and
 * invoice.total stay the price of the stay and transport, because owners are paid
 * from those. Only two questions add the entries: how much to charge the guest,
 * and whether what arrived is right. Both ask entryMoney() here.
 *
 * Seats: `event_programme.entriesTaken` counts entries sold or held. It changes
 * only with the programme row locked and in the same transaction as the order or
 * entry it stands for, so the last entry cannot be sold twice.
 */
import { randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { proEmail, proNoteCard, proReferenceCard } from "./emailBase.js";
import { type ProgrammeSettings, programmesOpen, settingsOf } from "./eventProgramme.js";
import { dayOf } from "./eventProgrammeJoin.js";
import { eventNightsIn, eventStayMoney, promisedPrice, splitStayRefund } from "./eventProgrammeMoney.js";
import { sendMail } from "./mailer.js";
import { notifyAdmins, notifyOwner, notifyUser } from "./notifications.js";
import { restateRevenue, reverseRevenue } from "./revenueLedger.js";
import { eventTablesMissing } from "./salesEventCredit.js";
import { addDays, eventEnded, todayEat } from "./salesEvents.js";
import { webOrigin } from "./salesPartnerCard.js";
import { sendSms } from "./sms.js";

type Db = any;
const shared: Db = prisma;
export const HOLD_MS = 30 * 60_000;
/** Pressing "pay" keeps the entries at least this long, enough for any way of paying to answer. */
export const PAY_MS = 20 * 60_000;
export const MAX_RUNNERS = 10;
export const SHIRTS = ["XS", "S", "M", "L", "XL", "XXL"] as const;

/** A refusal the guest may read. */
export class EntryRefused extends Error {
  constructor(message: string, readonly code: string, readonly status = 409) { super(message); this.name = "EntryRefused"; }
}

/** A Tanzanian number has its exact length; one from another country has 9 to 15 digits. */
const phone = z.string().trim().transform((v) => v.replace(/[\s().-]/g, "")).pipe(z.string().regex(/^(0\d{9}|\+?255\d{9}|\+?(?!0|255)\d{9,15})$/));
export const runnerSchema = z.object({
  name: z.string().trim().min(3).max(120).refine((v) => !/[<>]/.test(v) && /\p{L}{2}/u.test(v)),
  phone, emergencyPhone: phone, shirt: z.enum(SHIRTS),
}).strict().refine((r) => r.phone.slice(-9) !== r.emergencyPhone.slice(-9), { message: "The emergency contact must be another person's phone.", path: ["emergencyPhone"] });
export type Runner = z.infer<typeof runnerSchema>;
/** What the checkout sends for a stay booked for an event. No runners: a supporter. */
export const eventStaySchema = z.object({ programme: z.string().regex(/^[a-f0-9]{20}$/), runners: z.array(runnerSchema).max(MAX_RUNNERS) }).strict();

export const newOrderKey = () => randomBytes(24).toString("base64url");
export const ORDER_KEY = /^[A-Za-z0-9_-]{32}$/;
/** No 0, O, 1, I or L: the code is read aloud when a phone screen is broken. */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const newTicketCode = () => Array.from({ length: 12 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

/** The last days that matter to a guest, counted back from the first event day. */
export function entryDays(event: { startsOn: Date | string | null }, settings: Pick<ProgrammeSettings, "refundDays" | "nameDays">) {
  const start = dayOf(event.startsOn);
  return start ? { refundUntil: addDays(start, -settings.refundDays), nameUntil: addDays(start, -settings.nameDays) } : null;
}

// ---------------------------------------------------------------- How much to charge

/** Entry money on this booking, whatever became of the hold: a payment asked for with it must be compared with it. */
export async function entryMoney(bookingId: number | null | undefined, db: Db = shared): Promise<number> {
  if (!bookingId || !db.eventOrder) return 0;
  try {
    const order = await db.eventOrder.findUnique({ where: { bookingId }, select: { entryAmount: true } });
    return Number(order?.entryAmount ?? 0);
  } catch (error) {
    // Before the tables exist nobody can have bought an entry. Any other fault must stop the payment.
    if (eventTablesMissing(error)) return 0;
    throw error;
  }
}
/** The same invoice with its entry money noted, for expectedInvoicePaymentAmount(). */
export const withEntryMoney = async <T extends { bookingId?: number | null }>(invoice: T, db: Db = shared): Promise<T & { entryMoney: number }> => ({ ...invoice, entryMoney: await entryMoney(invoice.bookingId, db) });

/** The same for a list of bookings. Bookings without entries are not in the answer. */
export async function entryMoneyOf(bookingIds: number[], db: Db = shared): Promise<Map<number, number>> {
  if (!bookingIds.length || !db.eventOrder) return new Map();
  try {
    const orders: any[] = await db.eventOrder.findMany({ where: { bookingId: { in: bookingIds } }, select: { bookingId: true, entryAmount: true } });
    return new Map(orders.map((o) => [o.bookingId, Number(o.entryAmount)]));
  } catch (error) { if (eventTablesMissing(error)) return new Map(); throw error; }
}

/** For a way of paying: the entry money to add, with the entries kept for this guest, or why they cannot pay now. */
export async function entriesToCharge(bookingId: number | null | undefined): Promise<{ amount: number; refused?: { error: string; message: string } }> {
  try { await keepForPayment(bookingId); } catch (error) {
    if (error instanceof EntryRefused) return { amount: 0, refused: { error: error.code, message: error.message } };
    throw error;
  }
  return { amount: await entryMoney(bookingId) };
}

/** Did this much money taken back by the bank include the entries? */
export async function coversEntries(bookingId: number, amount: number, db: Db = shared): Promise<boolean> {
  if (!(await entryMoney(bookingId, db))) return false;
  const booking = await db.booking.findUnique({ where: { id: bookingId }, select: { totalAmount: true } });
  return amount > Number(booking?.totalAmount ?? 0) + 1;
}

/** What was bought for an event with this booking, or null. */
export async function orderOf(bookingId: number, db: Db = shared): Promise<any | null> {
  if (!db.eventOrder) return null;
  try { return await db.eventOrder.findUnique({ where: { bookingId } }); } catch (error) { if (eventTablesMissing(error)) return null; throw error; }
}

/** For the guest's own list of stays: which event each was booked for, and where its tickets are. */
export async function eventsOf(bookingIds: number[], db: Db = shared): Promise<Map<number, { title: string; entries: number; amount: number; tickets: string | null }>> {
  if (!bookingIds.length || !db.eventOrder) return new Map();
  try {
    const orders: any[] = await db.eventOrder.findMany({ where: { bookingId: { in: bookingIds } } });
    const titles = new Map<number, string>((orders.length ? await db.eventProgramme.findMany({ where: { id: { in: orders.map((o) => o.programmeId) } }, select: { id: true, title: true } }) : []).map((p: any) => [p.id, p.title]));
    return new Map(orders.map((o) => [o.bookingId, { title: titles.get(o.programmeId) ?? "the event", entries: o.entries, amount: Number(o.entryAmount), tickets: o.entries && ["PAID", "FULL"].includes(o.state) ? `/public/entries/${o.publicKey}` : null }]));
  } catch (error) { if (eventTablesMissing(error)) return new Map(); throw error; }
}

/** The order behind a paid stay, for the books. */
export async function paidOrder(db: Db, bookingId: number | null | undefined): Promise<any | null> {
  if (!bookingId || !db.eventOrder) return null;
  try {
    const order = await db.eventOrder.findUnique({ where: { bookingId } });
    return order?.state === "PAID" ? order : null;
  } catch (error) { if (eventTablesMissing(error)) return null; throw error; }
}
export async function paidOrders(paidAt?: { gte?: Date; lte?: Date }, db: Db = shared): Promise<any[]> {
  if (!db.eventOrder) return [];
  try { return await db.eventOrder.findMany({ where: { state: "PAID", ...(paidAt ? { paidAt } : {}) }, select: { id: true, entryAmount: true, contribution: true, organiserKind: true, contributionTo: true } }); }
  catch (error) { if (eventTablesMissing(error)) return []; throw error; }
}

// ---------------------------------------------------------------- Seats

type Locked = { id: number; eventId: number; status: string; settings: ProgrammeSettings; entriesTaken: number; calledOffAt: Date | null };
/** The programme as it is this moment, held until the transaction ends. A plain read could be a moment old. */
async function lock(tx: Db, id: number): Promise<Locked> {
  const [row] = await tx.$queryRaw`SELECT id, eventId, status, settings, entriesTaken, calledOffAt FROM event_programme WHERE id = ${id} FOR UPDATE`;
  if (!row) throw new EntryRefused("This event is not selling entries.", "EVENT_CLOSED");
  return { ...row, id: Number(row.id), eventId: Number(row.eventId), entriesTaken: Number(row.entriesTaken), settings: settingsOf(row.settings) };
}

const seats = (tx: Db, id: number, change: number) => tx.eventProgramme.update({ where: { id }, data: { entriesTaken: { increment: change } } });

/** Puts entries that were not paid in time back on sale. The programme is locked already. */
async function release(tx: Db, programme: Locked, now: Date) {
  const late: any[] = await tx.eventOrder.findMany({ where: { programmeId: programme.id, state: "HELD", heldUntil: { lte: now } }, select: { id: true, entries: true }, take: 500 });
  for (const order of late) {
    // Someone may be paying at this moment, which gives the order more time.
    const gone = await tx.eventOrder.updateMany({ where: { id: order.id, state: "HELD", heldUntil: { lte: now } }, data: { state: "LAPSED" } });
    if (gone.count && order.entries) { await seats(tx, programme.id, -order.entries); programme.entriesTaken -= order.entries; }
  }
  return late.length;
}

/** Takes seats, or answers false. The programme is locked already. */
async function take(tx: Db, programme: Locked, entries: number, now: Date): Promise<boolean> {
  if (!entries) return true;
  const all = programme.settings.entries ?? 0;
  if (programme.entriesTaken + entries > all) await release(tx, programme, now);
  if (programme.entriesTaken + entries > all) return false;
  await seats(tx, programme.id, entries);
  programme.entriesTaken += entries;
  return true;
}
const NONE_LEFT = (left: number) => new EntryRefused(left > 0 ? `Only ${left} ${left === 1 ? "entry is" : "entries are"} left.` : "The last entries have just gone.", "ENTRIES_GONE");

// ---------------------------------------------------------------- What a stay may buy

/** Why entries cannot be bought today, or null. */
export function notOnSale(programme: { status: string }, event: { status: string; startsOn: Date | string | null; endsOn: Date | string | null }, settings: ProgrammeSettings, today = todayEat()): string | null {
  const days = entryDays(event, settings);
  if (!programmesOpen() || programme.status !== "SELLING" || !days || settings.entryFee == null || !settings.entries || event.status !== "LIVE" || eventEnded(event)) return "This event is not selling entries.";
  return today > days.nameUntil ? "Entries for this event are closed." : null;
}

/** The calendar day a guest asked for: a plain day as written, a full moment as it is in Dar es Salaam. Never the server's own clock. */
export const askedDay = (value: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? value.trim() : todayEat(new Date(value)));
export type StayAsked = { checkIn: string; checkOut: string };

/** The programme a joined property sells for on these nights, or null. For the checkout to offer entries. */
export async function programmeOfStay(db: Db, propertyId: number, stay: StayAsked) {
  if (!programmesOpen() || !db.eventProgrammeProperty) return null;
  const rows: any[] = await db.eventProgrammeProperty.findMany({ where: { propertyId, state: "JOINED" } });
  for (const row of rows) {
    const nights = eventNightsIn(stay, { first: dayOf(row.firstNight)!, last: dayOf(row.lastNight)! });
    if (!nights) continue;
    const programme = await db.eventProgramme.findUnique({ where: { id: row.programmeId } });
    const event = programme?.status === "SELLING" ? await db.salesEvent.findUnique({ where: { id: programme.eventId } }) : null;
    if (event && !notOnSale(programme, event, settingsOf(programme.settings))) return { row, programme, event, settings: settingsOf(programme.settings), nights };
  }
  return null;
}

export type EventStay = Awaited<ReturnType<typeof eventStayFor>>;
/** Checks the event a checkout named and works out its money. Nothing is kept yet. */
export async function eventStayFor(db: Db, input: {
  ask: z.infer<typeof eventStaySchema>; propertyId: number; currency: string | null; stay: StayAsked; nights: number;
  price: number; room: any | null; roomIndex: number; roomsQty: number; guestCount: number; commissionPercent: number;
}) {
  const found = await programmeOfStay(db, input.propertyId, input.stay);
  if (!found || found.programme.publicKey !== input.ask.programme || (input.currency || "TZS") !== "TZS") throw new EntryRefused("This stay cannot be booked for the event on these nights.", "EVENT_CLOSED");
  const { runners } = input.ask, { settings, row, programme, event, nights: eventNightCount } = found;
  if (runners.length > input.guestCount) throw new EntryRefused("More people are running than are staying.", "TOO_MANY_RUNNERS", 400);
  const percent = Number(row.percent), entryFee = settings.entryFee!;
  const money = eventStayMoney({
    price: input.price, promised: promisedPrice(row.prices, input.room, input.roomIndex), nights: input.nights, eventNights: eventNightCount, room: input.room,
    roomsQty: input.roomsQty, guestCount: input.guestCount, commissionPercent: input.commissionPercent, percent, entries: runners.length, entryFee,
  });
  return { programmeId: programme.id as number, eventId: event.id as number, propertyId: input.propertyId, runners, percent, entryFee, eventNights: eventNightCount, money };
}

/** Holds the entries for a new booking, inside the transaction that creates it. */
export async function placeOrder(tx: Db, stay: EventStay, bookingId: number, now = new Date()): Promise<{ key: string; heldUntil: Date }> {
  const programme = await lock(tx, stay.programmeId);
  const joined = await tx.eventProgrammeProperty.count({ where: { programmeId: programme.id, propertyId: stay.propertyId, state: "JOINED" } });
  if (programme.status !== "SELLING" || !joined || programme.settings.entryFee !== stay.entryFee) throw new EntryRefused("Something changed while you were booking. Look at the price again.", "EVENT_CHANGED");
  if (!(await take(tx, programme, stay.runners.length, now))) throw NONE_LEFT((programme.settings.entries ?? 0) - programme.entriesTaken);
  const { money } = stay, key = newOrderKey(), heldUntil = new Date(now.getTime() + HOLD_MS);
  const order = await tx.eventOrder.create({ data: {
    publicKey: key, programmeId: programme.id, bookingId, propertyId: stay.propertyId, state: "HELD", entries: stay.runners.length, entryFee: stay.entryFee, entryAmount: money.entryAmount, eventNights: stay.eventNights,
    percent: stay.percent, stayNet: money.stayNet, contribution: money.contribution, ownerNet: money.ownerNet, contributionTo: programme.settings.contributionTo, organiserKind: programme.settings.organiser.kind, heldUntil,
  } });
  if (stay.runners.length) await tx.eventEntry.createMany({ data: stay.runners.map((runner) => ({ ...runner, code: newTicketCode(), orderId: order.id, programmeId: programme.id, state: "WAITING", fee: stay.entryFee })) });
  return { key, heldUntil };
}

/** Called when a guest presses pay: their entries must still be theirs until the answer comes. Any other booking passes untouched. */
export async function keepForPayment(bookingId: number | null | undefined, db: Db = shared, now = new Date()): Promise<void> {
  if (!bookingId || !db.eventOrder) return;
  let order: any;
  try { order = await db.eventOrder.findUnique({ where: { bookingId } }); } catch (error) { if (eventTablesMissing(error)) return; throw error; }
  if (!order || order.state === "PAID" || order.state === "FULL") return;
  await db.$transaction(async (tx: Db) => {
    const programme = await lock(tx, order.programmeId);
    if (programme.status !== "SELLING") throw new EntryRefused("This event is not selling entries now. Book the stay again without them.", "EVENT_CLOSED");
    const until = new Date(now.getTime() + PAY_MS);
    if ((await tx.eventOrder.updateMany({ where: { id: order.id, state: "HELD" }, data: { heldUntil: order.heldUntil > until ? order.heldUntil : until } })).count) return;
    if (!(await take(tx, programme, order.entries, now))) throw new EntryRefused("Your 30 minutes ran out and the last entries have gone. Book the stay again without them.", "ENTRIES_GONE");
    const back = await tx.eventOrder.updateMany({ where: { id: order.id, state: "LAPSED" }, data: { state: "HELD", heldUntil: until } });
    if (!back.count) throw new EntryRefused("This booking just changed. Open it again.", "EVENT_CHANGED");
  }, { maxWait: 5_000, timeout: 15_000 });
}

// ---------------------------------------------------------------- Paid

/**
 * The payment is confirmed. Runs inside the transaction that marks the invoice
 * paid, before the revenue record. A payment that came after the last entry had
 * gone keeps the stay, and every entry's money goes back.
 */
export async function settleOrder(tx: Db, invoiceId: number, now = new Date()): Promise<void> {
  if (!tx.eventOrder) return;
  let order: any, bill: any;
  try {
    bill = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { bookingId: true, invoiceNumber: true } });
    // An owner's own payout claim is about the same booking, and is not a guest paying.
    if (!bill || String(bill.invoiceNumber ?? "").startsWith("OINV-")) return;
    order = await tx.eventOrder.findUnique({ where: { bookingId: bill.bookingId } });
  } catch (error) { if (eventTablesMissing(error)) return; throw error; }
  if (!order || order.state === "PAID" || order.state === "FULL") return;
  const programme = await lock(tx, order.programmeId), off = Boolean(programme.calledOffAt);
  const mine = off ? null : await tx.eventOrder.updateMany({ where: { id: order.id, state: "HELD" }, data: { state: "PAID", paidAt: now } });
  let kept = Boolean(mine?.count);
  if (!kept && !off && (await take(tx, programme, order.entries, now))) kept = Boolean((await tx.eventOrder.updateMany({ where: { id: order.id, state: "LAPSED" }, data: { state: "PAID", paidAt: now } })).count);
  if (kept) { await tx.eventEntry.updateMany({ where: { orderId: order.id, state: "WAITING" }, data: { state: "VALID" } }); return; }
  // No race number, so the owner gives nothing either.
  if (off && (await tx.eventOrder.updateMany({ where: { id: order.id, state: "HELD" }, data: { state: "LAPSED" } })).count && order.entries) await seats(tx, programme.id, -order.entries);
  await tx.eventOrder.updateMany({ where: { id: order.id, state: "LAPSED" }, data: { state: "FULL", paidAt: now, contribution: 0, ownerNet: order.stayNet } });
  await tx.invoice.update({ where: { id: invoiceId }, data: { netPayable: order.stayNet } });
  await tx.eventEntry.updateMany({ where: { orderId: order.id, state: "WAITING" }, data: { state: "OWED", refundReason: off ? "CALLED_OFF" : "FULL", refundAskedAt: now } });
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const ticketsLink = (key: string) => `${webOrigin()}/public/entries/${key}`;

/** Sends the guest their tickets, once. Safe to call again: only the first call sends. */
export async function tellGuest(bookingId: number, db: Db = shared): Promise<void> {
  if (!db.eventOrder) return;
  try {
    const order = await db.eventOrder.findUnique({ where: { bookingId } });
    if (!order || !["PAID", "FULL"].includes(order.state) || order.toldAt) return;
    if (!(await db.eventOrder.updateMany({ where: { id: order.id, toldAt: null }, data: { toldAt: new Date() } })).count) return;
    const [booking, programme] = await Promise.all([
      db.booking.findUnique({ where: { id: bookingId }, select: { userId: true, guestName: true, guestPhone: true, user: { select: { email: true, phone: true } } } }),
      db.eventProgramme.findUnique({ where: { id: order.programmeId }, select: { title: true, publicKey: true } }),
    ]);
    if (!booking || !programme) return;
    if (!order.entries) return;
    const link = ticketsLink(order.publicKey), full = order.state === "FULL", count = `${order.entries} ${order.entries === 1 ? "entry" : "entries"}`, told = { eventName: programme.title, count, actionPath: `/public/entries/${order.publicKey}` };
    const jobs: Promise<unknown>[] = [];
    if (booking.userId) jobs.push(notifyUser(booking.userId, full ? "event_entries_full" : "event_tickets_ready", told));
    const to = booking.guestPhone || booking.user?.phone;
    if (to) jobs.push(sendSms(to, full ? `NoLSAF: your stay is confirmed, but the last entries for ${programme.title.slice(0, 50)} had gone when your payment arrived. We send the money for ${count} back to you.` : `NoLSAF: your ${count} for ${programme.title.slice(0, 50)}. Tickets: ${link}`));
    if (booking.user?.email) jobs.push(sendMail(booking.user.email, full ? `Your entry money for ${programme.title} is coming back` : `Your tickets for ${programme.title}`, proEmail(full ? "The last entries had gone" : "Your tickets are ready", full
      ? `<p style="margin:0 0 16px;color:#374151;line-height:1.7;">Your stay is confirmed. The last entries for ${escape(programme.title)} had gone when your payment arrived, so the money for ${count} goes back to you in full.</p>`
      : `<p style="margin:0 0 16px;color:#374151;line-height:1.7;">Hello ${escape(booking.guestName || "there")}, every runner has their own ticket for ${escape(programme.title)}. Show it when you collect the race number.</p>
        <p style="margin:0 0 16px;"><a href="${link}" style="color:#02665e;font-weight:700;">Open the tickets</a></p>
        ${proReferenceCard("Entries", String(order.entries), "The check-in code for your stay comes in its own message.", "#02665e", "#eaf7f4")}
        ${proNoteCard("#02665e", "Keep this link to yourself", "Anyone who opens it sees the tickets.", "#f2faf8")}`), undefined, { replyTo: "support@nolsaf.com", sensitiveContent: true }));
    if (full) jobs.push(notifyAdmins("event_entry_refund", { eventName: programme.title, count, why: "the last entries had gone when the payment arrived", programmeKey: programme.publicKey }));
    await Promise.allSettled(jobs);
  } catch (error: any) {
    if (!eventTablesMissing(error)) console.error("[event-entries] guest was not told", { bookingId, message: error?.message });
  }
}

// ---------------------------------------------------------------- Giving back

export type WhyBack = "GUEST" | "STAY" | "FULL" | "CALLED_OFF" | "CHARGEBACK";

/** Valid entries of one order become money to send back, and their seats go on sale. */
async function giveBack(tx: Db, order: any, where: Record<string, unknown>, reason: WhyBack, now: Date): Promise<number> {
  const programme = await lock(tx, order.programmeId);
  const back = await tx.eventEntry.updateMany({ where: { ...where, orderId: order.id, state: "VALID" }, data: { state: "OWED", refundReason: reason, refundAskedAt: now } });
  if (back.count) await seats(tx, programme.id, -back.count);
  return back.count;
}

/** The guest gives one entry back and keeps the stay. */
export async function returnEntry(tx: Db, order: any, entryId: number, now = new Date()): Promise<void> {
  if (!(await giveBack(tx, order, { id: entryId }, "GUEST", now))) throw new EntryRefused("This entry was given back already.", "NOT_VALID");
}

/**
 * A stay is cancelled. Asked before the last refund day, its entries go back with
 * it. Asked later, they stay good: the runner may sleep somewhere else.
 */
export async function returnEntriesWithStay(tx: Db, bookingId: number, askedAt: Date, now = new Date()): Promise<number> {
  if (!tx.eventOrder) return 0;
  let order: any;
  try { order = await tx.eventOrder.findUnique({ where: { bookingId } }); } catch (error) { if (eventTablesMissing(error)) return 0; throw error; }
  if (order?.state !== "PAID" || !order.entries) return 0;
  const programme = await tx.eventProgramme.findUnique({ where: { id: order.programmeId } }), event = await tx.salesEvent.findUnique({ where: { id: programme.eventId } });
  const days = entryDays(event, settingsOf(programme.settings));
  return days && todayEat(askedAt) <= days.refundUntil ? giveBack(tx, order, {}, "STAY", now) : 0;
}

/** Finance sent the money of these entries. One reference may cover several entries of one payment. */
export async function recordEntryRefund(tx: Db, input: { orderId: number; reference: string; adminId: number }, now = new Date()): Promise<{ count: number; amount: number }> {
  const owed: any[] = await tx.eventEntry.findMany({ where: { orderId: input.orderId, state: "OWED" }, select: { id: true, fee: true } });
  const done = owed.length ? await tx.eventEntry.updateMany({ where: { id: { in: owed.map((e) => e.id) }, state: "OWED" }, data: { state: "REFUNDED", refundedAt: now, refundReference: input.reference, refundedById: input.adminId } }) : { count: 0 };
  if (!owed.length || done.count !== owed.length) throw new EntryRefused("This refund changed while you had it open. Look at it again.", "CHANGED");
  for (const entry of owed) await reverseEntry(tx, input.orderId, entry, "EVENT_ENTRY_REFUND", "Entry refunded", now);
  return { count: owed.length, amount: owed.reduce((sum, e) => sum + Number(e.fee), 0) };
}
const reverseEntry = (tx: Db, orderId: number, entry: { id: number; fee: unknown }, sourceType: string, reason: string, now: Date) => reverseRevenue(tx, {
  original: { stream: "EVENT_ENTRY", sourceType: "EVENT_ORDER", sourceId: orderId }, sourceType, sourceId: entry.id, gross: Number(entry.fee), reason, recognizedAt: now,
});

/** The bank took the whole card payment back: the entries are no longer paid for, and nothing more is sent. */
export async function voidEntries(tx: Db, bookingId: number, now = new Date()): Promise<number> {
  if (!tx.eventOrder) return 0;
  const order = await tx.eventOrder.findUnique({ where: { bookingId } });
  if (!order) return 0;
  await giveBack(tx, order, {}, "CHARGEBACK", now);
  const rows: any[] = await tx.eventEntry.findMany({ where: { orderId: order.id, state: "OWED" }, select: { id: true, fee: true } });
  if (rows.length) await tx.eventEntry.updateMany({ where: { id: { in: rows.map((r) => r.id) }, state: "OWED" }, data: { state: "REFUNDED", refundReason: "CHARGEBACK", refundedAt: now, refundReference: "Card chargeback" } });
  for (const entry of rows) await reverseEntry(tx, order.id, entry, "EVENT_ENTRY_REFUND", "Card chargeback", now);
  return rows.length;
}

/** Takes the contribution's part of a stay refund out of the books, and answers what is left for the stay itself. */
export async function reverseContribution(db: Db, input: { bookingId: number; invoiceId: number; returned: number; sourceType: string; sourceId: number; reason: string; at: Date }): Promise<number> {
  const order = await paidOrder(db, input.bookingId);
  if (!order || !(Number(order.contribution) > 0)) return input.returned;
  const bill = await db.invoice.findUnique({ where: { id: input.invoiceId }, select: { total: true } });
  const { stay, contribution } = splitStayRefund(input.returned, Number(bill?.total ?? 0), Number(order.contribution));
  if (contribution > 0) await reverseRevenue(db, { original: { stream: "EVENT_CONTRIBUTION", sourceType: "EVENT_ORDER", sourceId: order.id }, sourceType: input.sourceType, sourceId: input.sourceId, gross: contribution, reason: input.reason, recognizedAt: input.at });
  return stay;
}

/** A guest was moved to another place: that owner promised the event nothing. */
export async function endContribution(tx: Db, bookingId: number, reason: string, now = new Date()): Promise<void> {
  if (!tx.eventOrder) return;
  let order: any;
  try { order = await tx.eventOrder.findUnique({ where: { bookingId } }); } catch (error) { if (eventTablesMissing(error)) return; throw error; }
  if (!order || !(Number(order.contribution) > 0)) return;
  await reverseRevenue(tx, { original: { stream: "EVENT_CONTRIBUTION", sourceType: "EVENT_ORDER", sourceId: order.id }, sourceType: "EVENT_CONTRIBUTION_END", sourceId: order.id, reason, recognizedAt: now });
  await tx.eventOrder.update({ where: { id: order.id }, data: { contribution: 0, ownerNet: order.stayNet } });
}

/**
 * The event will not happen: every paid entry goes back in full. The programme
 * closes in the same step, so nothing can be sold or paid into it any more.
 */
export async function callOff(tx: Db, programmeId: number, input: { reason: string; adminId: number }, now = new Date()): Promise<{ entries: number; ownerIds: number[] }> {
  const closed = await tx.eventProgramme.updateMany({ where: { id: programmeId, status: "SELLING" }, data: { status: "CLOSED", calledOffAt: now, calledOffReason: input.reason, updatedById: input.adminId } });
  if (!closed.count) throw new EntryRefused("This programme changed while you had it open. Look at it again.", "CHANGED");
  await lock(tx, programmeId);
  const back = await tx.eventEntry.updateMany({ where: { programmeId, state: "VALID" }, data: { state: "OWED", refundReason: "CALLED_OFF", refundAskedAt: now } });
  if (back.count) await seats(tx, programmeId, -back.count);
  const hosts: any[] = await tx.eventProgrammeProperty.findMany({ where: { programmeId, state: "JOINED" }, select: { ownerId: true } });
  await tx.eventProgrammeProperty.updateMany({ where: { programmeId, state: "JOINED" }, data: { state: "ENDED", endedAt: now, endReason: input.reason, endedById: input.adminId } });
  return { entries: back.count, ownerIds: [...new Set(hosts.map((h) => h.ownerId as number))] };
}

/** After an event is called off, owners get their full price again. Stays an owner already claimed stay as they were. */
async function freeContributions(db: Db): Promise<number> {
  const off: any[] = await db.eventProgramme.findMany({ where: { calledOffAt: { gte: new Date(Date.now() - 60 * 86_400_000) } }, select: { id: true } });
  const orders: any[] = off.length ? await db.eventOrder.findMany({ where: { programmeId: { in: off.map((p) => p.id) }, state: "PAID", contribution: { gt: 0 } } }) : [];
  let freed = 0;
  for (const order of orders) {
    const freedNow = await db.$transaction(async (tx: Db) => {
      await tx.$queryRaw`SELECT id FROM booking WHERE id = ${order.bookingId} FOR UPDATE`;
      if (await tx.invoice.findFirst({ where: { bookingId: order.bookingId, invoiceNumber: { startsWith: "OINV-" } }, select: { id: true } })) return false;
      // A cancelled stay keeps its lines: its refund takes both out of the books together.
      const stay = await tx.booking.findUnique({ where: { id: order.bookingId }, select: { status: true } });
      if (!stay || stay.status === "CANCELED") return false;
      const bill = await tx.invoice.findFirst({ where: { bookingId: order.bookingId, invoiceNumber: { startsWith: "INV-" }, status: "PAID" }, select: { id: true, total: true, commissionAmount: true } });
      await endContribution(tx, order.bookingId, "The event was called off");
      if (!bill) return true;
      await tx.invoice.update({ where: { id: bill.id }, data: { netPayable: order.stayNet } });
      await restateRevenue(tx, { original: { stream: "ACCOMMODATION", sourceType: "INVOICE", sourceId: bill.id }, sourceType: "EVENT_CALLED_OFF", sourceId: order.id, now: { gross: Number(bill.total), commission: Number(bill.commissionAmount ?? 0), partnerNet: Number(order.stayNet) }, reason: "The event was called off, so the owner gives nothing" });
      return true;
    });
    if (freedNow) freed++;
  }
  return freed;
}

// ---------------------------------------------------------------- Every few minutes

/** Entries not paid in time go back on sale, runners' details of abandoned bookings are deleted, and missed messages are sent. */
export async function tidyEntries(db: Db = shared, now = new Date()): Promise<void> {
  if (!db.eventOrder) return;
  try {
    const late: any[] = await db.eventOrder.findMany({ where: { state: "HELD", heldUntil: { lte: now } }, select: { programmeId: true }, distinct: ["programmeId"], take: 50 });
    for (const { programmeId } of late) await db.$transaction(async (tx: Db) => release(tx, await lock(tx, programmeId), now), { maxWait: 5_000, timeout: 20_000 });

    // The unpaid booking is deleted by its own worker; what it knew about the runners goes with it.
    const old: any[] = await db.eventOrder.findMany({ where: { state: "LAPSED" }, select: { id: true, bookingId: true }, orderBy: { id: "asc" }, take: 500 });
    const alive = new Set(old.length ? (await db.booking.findMany({ where: { id: { in: old.map((o) => o.bookingId) } }, select: { id: true } })).map((b: any) => b.id) : []);
    const gone = old.filter((o) => !alive.has(o.bookingId)).map((o) => o.id);
    if (gone.length) await db.$transaction([db.eventEntry.deleteMany({ where: { orderId: { in: gone }, state: "WAITING" } }), db.eventOrder.deleteMany({ where: { id: { in: gone }, state: "LAPSED" } })]);

    const untold: any[] = await db.eventOrder.findMany({ where: { state: { in: ["PAID", "FULL"] }, toldAt: null, paidAt: { lte: new Date(now.getTime() - 2 * 60_000) } }, select: { bookingId: true }, take: 50 });
    for (const { bookingId } of untold) await tellGuest(bookingId, db);
    await freeContributions(db);
  } catch (error) {
    if (!eventTablesMissing(error)) throw error;
  }
}

/** Everyone who bought an entry, and every owner, hears once that the event is off. */
export async function tellCalledOff(programme: { id: number; title: string }, reason: string, ownerIds: number[], db: Db = shared): Promise<void> {
  const orders: any[] = await db.eventOrder.findMany({ where: { programmeId: programme.id, state: "PAID", entries: { gt: 0 } }, select: { bookingId: true, publicKey: true } });
  for (let i = 0; i < orders.length; i += 10) {
    const some = orders.slice(i, i + 10), bookings: any[] = await db.booking.findMany({ where: { id: { in: some.map((o) => o.bookingId) } }, select: { id: true, userId: true, guestPhone: true } });
    await Promise.allSettled(bookings.flatMap((b) => [
      ...(b.userId ? [notifyUser(b.userId, "event_called_off", { eventName: programme.title, reason, actionPath: `/public/entries/${some.find((o) => o.bookingId === b.id)?.publicKey}` })] : []),
      ...(b.guestPhone ? [sendSms(b.guestPhone, `NoLSAF: ${programme.title.slice(0, 50)} will not happen. Your entry money comes back in full. Your stay is still booked: keep it, or cancel it in My account with a full refund.`)] : []),
    ]));
  }
  for (const ownerId of ownerIds) await notifyOwner(ownerId, "event_programme_ended", { eventName: programme.title, reason });
}

/** What happens to the entries of a stay when it is cancelled now. For the guest to read before deciding. */
export async function entriesOnCancel(db: Db, bookingId: number, now = new Date()): Promise<{ count: number; amount: number; back: boolean; calledOff: boolean } | null> {
  const order = await orderOf(bookingId, db);
  if (order?.state !== "PAID") return null;
  const programme = await db.eventProgramme.findUnique({ where: { id: order.programmeId } }), event = programme && (await db.salesEvent.findUnique({ where: { id: programme.eventId } }));
  const days = event && entryDays(event, settingsOf(programme.settings)), valid = await db.eventEntry.count({ where: { orderId: order.id, state: "VALID" } });
  return { count: valid, amount: valid * Number(order.entryFee), back: Boolean(days) && todayEat(now) <= days!.refundUntil, calledOff: Boolean(programme?.calledOffAt) };
}
