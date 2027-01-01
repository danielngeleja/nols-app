// What everyone is told while a stay is moved. The inbox notes are written with the change itself;
// SMS, email and live updates go out after it is saved and never undo it.
import type { Notification, Prisma } from "@prisma/client";
import { prisma } from "@nolsaf/prisma";
import { getOwnerNewBookingEmail } from "./bookingEmailTemplates.js";
import { customerBookingReference } from "./customerBookingReference.js";
import { proEmail } from "./emailBase.js";
import { sendMail } from "./mailer.js";
import { maskPhone } from "./guestCodeRequests.js";
import { publishUserNotification } from "./notifications.js";
import { eatDate, esc, para, signOff } from "./proEmailParts.js";
import { sendSms } from "./sms.js";
import { stayBookingStyle } from "./stayBookingStyle.js";

export type Told = Notification[];
type Db = Pick<Prisma.TransactionClient, "notification" | "booking">;
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const tzs = (n: number) => `TZS ${Math.round(n).toLocaleString("en-US")}`;
export const stayDates = (stay: { checkIn: Date; checkOut: Date }) => `${eatDate(stay.checkIn)} to ${eatDate(stay.checkOut)}`;

async function tell(db: Db, told: Told, to: { owner: number } | { guest: number }, kind: string, title: string, body: string, meta: Record<string, string | number> = {}) {
  const person = "owner" in to ? { ownerId: to.owner, userId: to.owner } : { userId: to.guest };
  told.push(await db.notification.create({ data: { ...person, unread: true, type: "booking", title, body, meta: { kind, ...meta } } }));
}

type Moving = { id: number; userId: number | null; checkIn: Date; checkOut: Date; roomsQty: number };
export type Offered = { ownerId: number; title: string; roomCode: string | null; guests: number; ownerNet: unknown; gives?: number };
const back = (refund: number) => (refund > 0 ? `, and ${tzs(refund)} goes back to you because it costs less` : "");

export const tellAsked = (db: Db, told: Told, stay: Moving, offer: Offered) =>
  tell(db, told, { owner: offer.ownerId }, "booking_move_asked", "Can you host a paid guest?",
    `NoLSAF is looking for a place for ${count(offer.guests, "guest")} at ${offer.title}${offer.roomCode ? `, ${offer.roomCode}` : ""}, ${count(stay.roomsQty, "room")}, ${stayDates(stay)}. The stay is already paid, and your payout would be ${tzs(Number(offer.ownerNet))}${offer.gives ? `. That is ${tzs(offer.gives)} less than your own price, and NoLSAF covers the same amount` : ""}. Answer in your account, or wait for our call. Nothing is booked until you agree.`,
    { bookingId: stay.id, bookingReference: customerBookingReference(stay.id) });

/** The first owner, as soon as somebody says their guest must move. Answered in the owner's own account. */
export const tellCheck = (db: Db, told: Told, stay: Moving, from: { ownerId: number; title: string }) =>
  tell(db, told, { owner: from.ownerId }, "booking_move_check", "Can you still host this guest?",
    `NoLSAF was told that you cannot host the guest booked at ${from.title}, ${stayDates(stay)}. Tell us if that is right. If we hear nothing, the guest may be moved to another place.`,
    { bookingId: stay.id, bookingReference: customerBookingReference(stay.id) });

export const tellNotNeeded = (db: Db, told: Told, stay: Moving, offer: Offered) =>
  tell(db, told, { owner: offer.ownerId }, "booking_move_off", "This guest is not coming to you",
    `The guest we asked you about for ${offer.title}, ${stayDates(stay)}, will not stay with you. You can keep selling the room.`);

export async function tellGuest(db: Db, told: Told, stay: Moving, from: string, offer: Pick<Offered, "title"> | null, news: "PROPOSED" | "CHOOSE" | "DISPUTED" | "TAKEN" | "WITHDRAWN" | "REFUND" | "CLOSED" | "REFUNDED", refund = 0) {
  if (!stay.userId) return;
  const [title, body] = {
    PROPOSED: ["We found you another place", `We can move your stay from ${from} to ${offer?.title}, ${stayDates(stay)}. You pay nothing more${back(refund)}. Open your booking to answer, or wait for our call. Nothing changes until you agree.`],
    CHOOSE: ["Choose your new place", `${from} cannot host you, ${stayDates(stay)}. Open your booking to see the places we found near it. You pay nothing more.`],
    DISPUTED: ["Your host says they can take you", `The host at ${from} says your room is ready, ${stayDates(stay)}. NoLSAF is checking with them and will call you. Your booking has not changed.`],
    TAKEN: ["That place cannot take you", `${offer?.title} cannot host you, ${stayDates(stay)}. Open your booking to choose another place.`],
    WITHDRAWN: ["We are looking for another place", `${offer?.title} is no longer an option for ${stayDates(stay)}. Open your booking to see what is left, or wait for our call.`],
    REFUND: ["We are looking at your refund", `We could not agree on another place for your stay at ${from}, ${stayDates(stay)}. Our team is now looking at a refund and will call you.`],
    REFUNDED: ["Your money is on its way back", `NoLSAF sent back ${tzs(refund)}, because your new place costs less than the first one. It goes to the way you paid.`],
    CLOSED: ["Your stay has not moved", `Your stay at ${from}, ${stayDates(stay)}, stays as it was, and your code still works.`],
  }[news];
  await tell(db, told, { guest: stay.userId }, `booking_move_${news.toLowerCase()}`, title, body, { bookingId: stay.id, bookingReference: customerBookingReference(stay.id) });
}

export async function tellMoved(db: Db, told: Told, stay: Moving & { guestName: string | null }, from: { ownerId: number; title: string }, to: { ownerId: number; title: string }, refund = 0) {
  const bookingReference = customerBookingReference(stay.id), dates = stayDates(stay);
  await tell(db, told, { owner: from.ownerId }, "booking_moved_away", "A guest was moved from you",
    `NoLSAF moved ${stay.guestName?.trim() || "the guest"} from ${from.title}, ${dates}, to another place. Do not expect them. Their code no longer works, and there is no payout for this stay.`);
  await tell(db, told, { owner: to.ownerId }, "booking_moved_here", "A paid guest is coming to you",
    `NoLSAF moved a stay to ${to.title}, ${dates}, ${count(stay.roomsQty, "room")}. It is already paid, so do not charge the guest. They will show a new code when they arrive.`,
    { bookingId: stay.id, bookingReference });
  if (stay.userId) await tell(db, told, { guest: stay.userId }, "booking_relocated", "Your new stay is confirmed",
    `Your stay is now at ${to.title}, ${dates}. Open My Bookings for your new arrival code. The old code no longer works. You pay nothing more${back(refund)}.`,
    { bookingId: stay.id, bookingReference });
}

/** After the change is saved: the inboxes that are open right now. */
export const publishTold = (told: Told) => told.forEach((note) => publishUserNotification(note, String((note.meta as { kind?: unknown } | null)?.kind ?? "")));

const webAt = (path: string) => `${(process.env.WEB_ORIGIN || "https://www.nolsaf.com").replace(/\/+$/, "")}${path}`;
const realEmail = (email?: string | null) => (email && !/\.invalid$/i.test(email) ? email : null);

/** The same question by SMS and email. Best effort: it is already in their account. */
export async function askFirstOwner(bookingId: number): Promise<void> {
  try {
    const stay = await prisma.booking.findUnique({ where: { id: bookingId }, select: { checkIn: true, checkOut: true, property: { select: { title: true, owner: { select: { phone: true, email: true } } } } } });
    if (!stay) return;
    const { title, owner } = stay.property, dates = stayDates(stay), link = webAt(`/owner/move/${customerBookingReference(bookingId)}`), email = realEmail(owner.email);
    await Promise.all([
      owner.phone ? sendSms(owner.phone, `NoLSAF: we were told you cannot host the guest at ${title}, ${dates}. Is that right? Answer here: ${link}`).catch(() => null) : null,
      email ? sendMail(email, `Can you still host your guest at ${title}?`, proEmail("Can you still host this guest?", para(`We were told that you cannot host the guest booked at <strong>${esc(title)}</strong>, ${esc(dates)}. Is that right?`) + para(`<a href="${esc(link)}">Answer in your NoLSAF account</a>. If we hear nothing, the guest may be moved to another place.`) + signOff()), undefined, { replyTo: "support@nolsaf.com" }).catch(() => null) : null,
    ]);
  } catch (error: any) {
    console.warn("[relocation] The first owner could not be asked", error?.message || error);
  }
}

/** A guest who has to choose, by SMS and email. The note is already in their account. */
export async function askGuest(bookingId: number): Promise<void> {
  try {
    const stay = await prisma.booking.findUnique({ where: { id: bookingId }, select: { checkIn: true, checkOut: true, property: { select: { title: true } }, user: { select: { phone: true, email: true } } } });
    if (!stay?.user) return;
    const dates = stayDates(stay), link = webAt(`/account/bookings/${customerBookingReference(bookingId)}#move`), email = realEmail(stay.user.email);
    await Promise.all([
      stay.user.phone ? sendSms(stay.user.phone, `NoLSAF: ${stay.property.title} cannot host you, ${dates}. Choose your new place here: ${link} You pay nothing more.`).catch(() => null) : null,
      email ? sendMail(email, "Choose your new place", proEmail("Choose your new place", para(`<strong>${esc(stay.property.title)}</strong> cannot host you, ${esc(dates)}. We found places near it for the same dates, and you pay nothing more.`) + para(`<a href="${esc(link)}">Open your booking to choose</a>.`) + signOff()), undefined, { replyTo: "support@nolsaf.com" }).catch(() => null) : null,
    ]);
  } catch (error: any) {
    console.warn("[relocation] The guest could not be asked", error?.message || error);
  }
}

/** The owner a guest chose, when they would give up part of their price. */
export async function askNewOwner(bookingId: number): Promise<void> {
  try {
    const offer = await prisma.bookingRelocationOffer.findFirst({ where: { status: "PENDING", relocation: { bookingId, active: true } }, orderBy: { id: "desc" }, select: { title: true, ownerNet: true, guests: true, owner: { select: { phone: true } }, relocation: { select: { booking: { select: { checkIn: true, checkOut: true } } } } } });
    if (offer?.owner.phone) await sendSms(offer.owner.phone, `NoLSAF: can you host ${count(offer.guests, "guest")} at ${offer.title}, ${stayDates(offer.relocation.booking)}? Already paid, your payout is ${tzs(Number(offer.ownerNet))}. Answer here: ${webAt(`/owner/move/${customerBookingReference(bookingId)}`)}`);
  } catch (error: any) {
    console.warn("[relocation] The new owner could not be asked", error?.message || error);
  }
}

/** Says what a yes means, then the code. Returns where it went, masked, or null when nobody was reached. */
export async function sendMoveCode(job: { party: "OWNER" | "GUEST"; code: string; to: { phone?: string | null; email?: string | null }; stay: { checkIn: Date; checkOut: Date }; title: string; ownerNet: number; refund: number; guests: number }): Promise<string | null> {
  const dates = stayDates(job.stay), email = realEmail(job.to.email);
  const means = job.party === "OWNER"
    ? `you host ${count(job.guests, "guest")} at ${job.title}, ${dates}, and your payout is ${tzs(job.ownerNet)}`
    : `your stay moves to ${job.title}, ${dates}. You pay nothing more${job.refund > 0 ? `, and ${tzs(job.refund)} comes back to you` : ""}`;
  const [texted, mailed] = await Promise.all([
    job.to.phone ? sendSms(job.to.phone, `NoLSAF code ${job.code}. Read it to us only if you agree: ${means}. It ends in 5 minutes.`, { sensitiveContent: true }).catch(() => null) : null,
    email ? sendMail(email, "Your NoLSAF code to agree", proEmail("Your code to agree", para(`Read this code to us only if you agree: ${esc(means)}.`) + para(`<strong style="font-size:24px;letter-spacing:4px">${esc(job.code)}</strong>`) + para("It ends in 5 minutes. If you do not agree, do not share it.") + signOff()), undefined, { replyTo: "support@nolsaf.com" }).catch(() => null) : null,
  ]);
  const went = [reached(texted as any) && maskPhone(job.to.phone), reached(mailed as any) && "their email"].filter(Boolean).join(" and ");
  return went || null;
}

const reached = (result: { success?: boolean; provider?: string } | null) => Boolean(result?.success && result.provider && !["console", "suppressed"].includes(result.provider));

/** SMS and email to both owners. Says who was reached, so an admin can call the other one. */
export async function sendToOwners(bookingId: number, job: { owners: number[]; fromTitle: string; ownerNet: number }): Promise<{ oldOwner: boolean; newOwner: boolean }> {
  const none = { oldOwner: false, newOwner: false };
  try {
    const [stay, people] = await Promise.all([
      prisma.booking.findUnique({ where: { id: bookingId }, select: { guestName: true, checkIn: true, checkOut: true, roomsQty: true, property: { select: { title: true, roomsSpec: true } } } }),
      prisma.user.findMany({ where: { id: { in: job.owners } }, select: { id: true, name: true, phone: true, email: true } }),
    ]);
    if (!stay) return none;
    const [was, now] = job.owners.map((id) => people.find((person) => person.id === id)), dates = stayDates(stay);
    const io = (global as any).io;
    job.owners.forEach((id) => io?.to?.(`owner:${id}`)?.emit("owner:bookings:updated", { bookingId }));
    const reach = async (person: typeof was, sms: string, mail: { subject: string; html: string }) => {
      const email = realEmail(person?.email);
      const [texted, mailed] = await Promise.all([
        person?.phone ? sendSms(person.phone, sms).catch(() => null) : null,
        email ? sendMail(email, mail.subject, mail.html, undefined, { replyTo: "support@nolsaf.com" }).catch(() => null) : null,
      ]);
      return reached(texted as any) || reached(mailed as any);
    };
    const [oldOwner, newOwner] = await Promise.all([
      reach(was, `NoLSAF: the guest for ${job.fromTitle}, ${dates}, was moved to another place. Do not expect them. Their code no longer works.`, {
        subject: `A guest was moved from ${job.fromTitle}`,
        html: proEmail("A guest was moved from you", para(`The stay at <strong>${esc(job.fromTitle)}</strong>, ${esc(dates)}, was moved to another place. Do not expect this guest. Their code no longer works, and there is no payout for this stay.`) + signOff()),
      }),
      reach(now, `NoLSAF: a paid guest is coming to ${stay.property.title}, ${dates}, ${count(stay.roomsQty, "room")}. Do not charge them. Your payout: ${tzs(job.ownerNet)}. They will show a new code.`,
        getOwnerNewBookingEmail({ ownerName: now?.name || "there", propertyName: stay.property.title, guestName: stay.guestName || undefined, checkIn: stay.checkIn, checkOut: stay.checkOut, roomsQty: stay.roomsQty, bookingStyle: stayBookingStyle(stay.property.roomsSpec), netPayout: job.ownerNet, bookingId })),
    ]);
    return { oldOwner, newOwner };
  } catch (error: any) {
    console.warn("[relocation] The owners could not be reached", error?.message || error);
    return none;
  }
}
