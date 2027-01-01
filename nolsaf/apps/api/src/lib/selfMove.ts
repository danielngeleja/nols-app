/**
 * A move run by the people it is about, each in their own account: the guest starts it and chooses,
 * the owner says they cannot host, a new owner answers. It adds no rule of its own. Every step goes
 * through changeCase, so the guards on price, distance, codes and refunds are the same for everybody.
 */
import { createHash } from "node:crypto";
import type { Request } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { adminBookingReference } from "./adminBookingReference.js";
import { auditOrThrow } from "./audit.js";
import { invalidateOwnerReports } from "./cache.js";
import { changeCase, deliverRelocation, loadStay, NoPin, pickPlaces, spent, type Action, type Dispatch, type Offer, type Party, type Proof } from "./bookingRelocation.js";
import { askFirstOwner, askGuest, askNewOwner, publishTold, tellGuest, type Told } from "./bookingRelocationNotices.js";
import { isCustomerBookingReference, matchesCustomerBookingReference } from "./customerBookingReference.js";
import { answerBy, MOST_SKIPS, MoveConflict, OWNER_SAYS, ownerHolds, ownerWords, startedBy, watchMoves } from "./moveGuards.js";
import { MOST_PLACES } from "./movePolicy.js";
import { notifyAdmins } from "./notifications.js";
import { buildPropertySlug, pickImages } from "./publicPropertyDto.js";

type Db = Prisma.TransactionClient;
const live = prisma as unknown as Db;
/** A guest may say this often that a host cannot take them, for one booking. */
const MOST_STARTS = 2;
const gone = "This changed a moment ago. Look at your booking again.";
const FREE = ["INVESTIGATING", "SEARCHING"];

export const GUEST_WHY = { HOST_SAID_NO: "The host said they cannot take them", CLOSED: "The place is closed or nobody is there", NOT_AS_BOOKED: "The room is not what they booked" } as const;
export const OWNER_WHY = { OVERBOOKED: "The room is already taken", REPAIRS: "The room is being repaired", EMERGENCY: "There is an emergency at the place", OTHER: "Another reason" } as const;
const words = z.string().trim().max(300).default("");
const party = { guests: z.number().int().min(1).max(500), children: z.number().int().min(0).max(499) };
export const guestAct = z.discriminatedUnion("action", [
  z.object({ action: z.literal("START"), why: z.enum(["HOST_SAID_NO", "CLOSED", "NOT_AS_BOOKED"]), note: words }).strict(),
  z.object({ action: z.literal("CHOOSE"), key: z.string().regex(/^[A-Za-z0-9_-]{22}$/), ...party }).strict(),
  z.object({ action: z.literal("NONE"), note: words, ...party }).strict(),
  z.object({ action: z.enum(["AGREE", "DECLINE", "CHANGE", "STOP"]) }).strict(),
]);
export type GuestAct = z.infer<typeof guestAct>;
export const placesFor = z.object({ guests: z.coerce.number().int().min(1).max(500), children: z.coerce.number().int().min(0).max(499).default(0) });

const placeSelect = { id: true, title: true, type: true, district: true, regionName: true, nrmsBookingKey: true, photos: true, images: { where: { status: "READY" }, take: 4, select: { url: true, thumbnailUrl: true, status: true } } } as const;
type PlaceRow = Prisma.PropertyGetPayload<{ select: typeof placeSelect }>;
const looks = (p: PlaceRow) => ({
  title: p.title, type: p.type, area: [p.district, p.regionName].filter(Boolean).join(", "),
  photo: pickImages({ images: p.images as any, photos: p.photos, limit: 1 })[0] ?? null,
  slug: buildPropertySlug(p.title, p.nrmsBookingKey),
});

/** The guest's own booking, found by the reference in their link. */
export async function ownBooking(userId: number, reference: string): Promise<number | null> {
  if (!isCustomerBookingReference(reference)) return null;
  const rows = await prisma.booking.findMany({ where: { userId }, select: { id: true } });
  return rows.find((one) => matchesCustomerBookingReference(reference, one.id))?.id ?? null;
}

const openCase = (bookingId: number) => prisma.bookingRelocation.findFirst({
  where: { bookingId, active: true },
  select: {
    id: true, status: true, openedBy: true, fromOwnerId: true, fromTitle: true, createdAt: true, paid: true,
    booking: { select: { userId: true, checkIn: true, nrmsReservation: { select: { adults: true, children: true } } } },
    offers: { where: { status: { in: ["PENDING", "OWNER_ACCEPTED", "ACCEPTED"] } }, orderBy: { id: "desc" }, take: 1, select: { createdBy: true, createdAt: true, status: true, distanceKm: true, roomCode: true, listTotal: true, property: { select: placeSelect } } },
  },
});

/** Where the guest's move stands, in the words of their own page. */
export async function moveView(bookingId: number) {
  const row = await openCase(bookingId);
  if (!row) {
    const [starts, used] = await Promise.all([startsBy(live, bookingId), spent(live, bookingId)]);
    const fits = !used.moved && starts < MOST_STARTS && (await loadStay(live, bookingId).then(() => true, (e) => { if (e instanceof MoveConflict) return false; throw e; }));
    return { stage: "NONE" as const, canStart: fits, tooOften: starts >= MOST_STARTS };
  }
  const { booking, offers: [offer] } = row, word = (await ownerWords(live, bookingId)).get(row.id), by = startedBy(row.openedBy, booking.userId, row.fromOwnerId);
  const holds = ownerHolds(word, row.createdAt, booking.checkIn, new Date(), by === "GUEST"), paid = Number(row.paid);
  const stage = row.status === "REFUND_REQUIRED" ? "REFUND" : row.status === "READY" ? "READY" : row.status === "AWAITING_OWNER" ? "NEW_HOST" : row.status === "AWAITING_GUEST" ? "OFFERED"
    : !holds ? "CHOOSE" : word?.said === "CAN_HOST" ? "DISPUTED" : "ASKING";
  const { adults = 0, children = 0 } = booking.nrmsReservation ?? {};
  return {
    stage, startedBy: by, from: row.fromTitle, startedAt: row.createdAt, paid,
    until: stage === "ASKING" ? answerBy(row.createdAt, booking.checkIn) : stage === "NEW_HOST" ? answerBy(offer.createdAt, booking.checkIn) : null,
    party: { guests: Math.max(1, adults + children), children },
    canStop: by === "GUEST" && word?.said !== "CANNOT_HOST" && stage !== "REFUND",
    canChange: stage === "NEW_HOST" && (await spent(live, bookingId)).skipped < MOST_SKIPS,
    offer: offer ? { ...looks(offer.property), km: Number(offer.distanceKm ?? 0), room: offer.roomCode, listTotal: Number(offer.listTotal), refund: Math.max(0, paid - Number(offer.listTotal)) } : null,
  };
}
async function startsBy(db: Db, bookingId: number) {
  const rows = await db.bookingRelocation.findMany({ where: { bookingId }, select: { openedBy: true, booking: { select: { userId: true } } } });
  return rows.filter((one) => one.openedBy === one.booking.userId).length;
}

/** Changes when the price does, so nobody agrees to a price they did not see. Carries no id. */
const keyOf = (caseId: number, o: Offer) => createHash("sha256").update([caseId, o.propertyId, o.roomCode, o.listTotal, o.ownerNet].join("|")).digest("base64url").slice(0, 22);

/** The places left for this guest, best first. Only once the first owner is out of the way. */
async function choices(bookingId: number, who: Party) {
  const row = await openCase(bookingId);
  if (!row || !FREE.includes(row.status) || row.offers.length) throw new MoveConflict(gone);
  const holds = ownerHolds((await ownerWords(live, bookingId)).get(row.id), row.createdAt, row.booking.checkIn, new Date(), row.openedBy === row.booking.userId);
  if (holds) throw new MoveConflict("Your host has not answered yet. You can choose as soon as they do.");
  const used = await spent(live, bookingId), left = used.moved || used.skipped >= MOST_SKIPS ? 0 : MOST_PLACES - used.refused;
  const offers = left <= 0 ? [] : await pickPlaces(live, bookingId, who, used.seen, left).catch((e) => { if (e instanceof NoPin) return []; throw e; });
  return { row, offers, used, left };
}
export async function movePlaces(bookingId: number, who: Party) {
  const { row, offers } = await choices(bookingId, who);
  const homes = await prisma.property.findMany({ where: { id: { in: offers.map((o) => o.propertyId) } }, select: placeSelect });
  return offers.flatMap((o) => {
    const home = homes.find((one) => one.id === o.propertyId);
    return home ? [{ key: keyOf(row.id, o), ...looks(home), km: o.km, room: o.roomCode, listTotal: o.listTotal, refund: o.refund, asksHost: o.gives > 0 }] : [];
  });
}

type Step = (input: Record<string, unknown>, proof?: Proof) => Promise<void>;
/** One locked change made of the engine's own steps, then everything that goes out once it is saved. */
async function run(req: Request, bookingId: number, change: (db: Db, step: Step, told: Told) => Promise<void>) {
  const { told, job } = await prisma.$transaction(async (db: Db) => {
    // Made in here, so a repeated try starts clean.
    const told: Told = [];
    let job: Dispatch | null = null;
    await change(db, async (input, proof) => {
      const at = input.action === "OPEN" ? {} : await db.bookingRelocation.findFirst({ where: { bookingId, active: true }, select: { id: true, revision: true } }).then((c) => {
        if (!c) throw new MoveConflict(gone);
        return { caseId: c.id, revision: c.revision };
      });
      job = (await changeCase(db, req, bookingId, { ...input, ...at } as Action, told, { ...proof, self: true })) ?? job;
    }, told);
    return { told, job: job as Dispatch | null };
  }, { isolationLevel: "Serializable", timeout: 20000 });
  publishTold(told);
  if (job) {
    job.owners.forEach(invalidateOwnerReports);
    void watchMoves(bookingId, Number(req.user?.id));
    await deliverRelocation(bookingId, job);
  }
  return Boolean(job);
}
const currentOffer = async (db: Db, bookingId: number, status: "PENDING" | "OWNER_ACCEPTED") => {
  const offer = await db.bookingRelocationOffer.findFirst({ where: { status, relocation: { bookingId, active: true } }, select: { id: true, ownerId: true } });
  if (!offer) throw new MoveConflict(gone);
  return offer;
};
/** Moves at once when both said yes and the first owner is out of the way. Otherwise an admin finishes it. */
async function finish(db: Db, bookingId: number, step: Step, offerId: number) {
  const c = await db.bookingRelocation.findFirst({ where: { bookingId, active: true }, select: { id: true, status: true, createdAt: true, openedBy: true, booking: { select: { checkIn: true, userId: true } } } });
  if (c?.status !== "READY" || ownerHolds((await ownerWords(db, bookingId)).get(c.id), c.createdAt, c.booking.checkIn, new Date(), c.openedBy === c.booking.userId)) return;
  await step({ action: "CONFIRM", offerId });
}
const versionOf = async (db: Db, bookingId: number) => (await db.booking.findUniqueOrThrow({ where: { id: bookingId }, select: { updatedAt: true } })).updatedAt.toISOString();
const placeOf = async (bookingId: number) => (await prisma.booking.findUnique({ where: { id: bookingId }, select: { property: { select: { title: true } } } }))?.property.title;

export async function guestMove(req: Request, bookingId: number, act: GuestAct): Promise<{ moved: boolean }> {
  switch (act.action) {
    case "START": {
      await run(req, bookingId, async (db, step) => {
        if ((await spent(db, bookingId)).moved || (await startsBy(db, bookingId)) >= MOST_STARTS) throw new MoveConflict("We need to talk with you about this stay. Please call NoLSAF.");
        await step({ action: "OPEN", refusal: true, version: await versionOf(db, bookingId), reason: `From the guest: ${GUEST_WHY[act.why]}.${act.note ? ` ${act.note}` : ""}` });
      });
      void askFirstOwner(bookingId);
      void watchMoves(bookingId, Number(req.user?.id));
      void notifyAdmins("stay_move_started", { by: "GUEST", bookingReference: adminBookingReference(bookingId), propertyTitle: await placeOf(bookingId) });
      return { moved: false };
    }
    case "CHOOSE": {
      const { row, offers } = await choices(bookingId, act), offer = offers.find((one) => keyOf(row.id, one) === act.key);
      if (!offer) throw new MoveConflict("That place changed or was just taken. Here is what is left now.");
      const moved = await run(req, bookingId, async (db, step) => {
        if (row.status === "INVESTIGATING") await step({ action: "SEARCH" });
        await step({ action: "OFFER", guests: act.guests, children: act.children, radius: offer.radius, propertyId: offer.propertyId, ownerId: offer.ownerId, roomCode: offer.roomCode, listTotal: offer.listTotal, ownerNet: offer.ownerNet });
        if (offer.gives > 0) return;
        const { id: offerId } = await currentOffer(db, bookingId, "OWNER_ACCEPTED");
        await step({ action: "RESPOND", party: "GUEST", accepted: true, offerId, note: "Chosen by the guest in their account" });
        await finish(db, bookingId, step, offerId);
      });
      if (offer.gives > 0) void askNewOwner(bookingId);
      return { moved };
    }
    case "NONE": {
      const { row, offers } = await choices(bookingId, act), now = new Date(), me = Number(req.user?.id);
      await run(req, bookingId, async (db, step) => {
        if (row.status === "INVESTIGATING") await step({ action: "SEARCH" });
        // Each place they were shown counts as a no, so the same ones never come back.
        for (const o of offers)
          await db.bookingRelocationOffer.create({ data: {
            relocationId: row.id, createdBy: me, propertyId: o.propertyId, ownerId: o.ownerId, title: o.title, roomCode: o.roomCode, distanceKm: o.km, guests: act.guests, children: act.children,
            radius: o.radius, listTotal: o.listTotal, ownerNet: o.ownerNet, status: "GUEST_DECLINED", guestNote: act.note || "None of the places suited them", guestRecordedBy: me, guestRespondedAt: now,
          } });
        // They saw every place there was: up to the most we show, or all that fitted.
        await step({ action: "REFUND", guests: act.guests, children: act.children, note: act.note.length >= 5 ? act.note : offers.length ? "The guest saw the places and none suited them." : "No place that fits was free." }, { nothingFits: true });
      });
      void notifyAdmins("stay_move_refund", { bookingReference: adminBookingReference(bookingId) });
      return { moved: false };
    }
    case "AGREE":
    case "DECLINE": {
      const accepted = act.action === "AGREE";
      return { moved: await run(req, bookingId, async (db, step) => {
        const { id: offerId } = await currentOffer(db, bookingId, "OWNER_ACCEPTED");
        await step({ action: "RESPOND", party: "GUEST", accepted, offerId, note: accepted ? "Agreed by the guest in their account" : "Refused by the guest in their account" });
        if (accepted) await finish(db, bookingId, step, offerId);
      }) };
    }
    case "CHANGE":
      await run(req, bookingId, async (db, step) => step({ action: "WITHDRAW", offerId: (await currentOffer(db, bookingId, "PENDING")).id, note: "The guest wants another place" }));
      return { moved: false };
    case "STOP":
      if (!(await moveView(bookingId).then((v) => v.stage !== "NONE" && v.canStop))) throw new MoveConflict("This move cannot be stopped here. Please call NoLSAF.");
      await run(req, bookingId, (_db, step) => step({ action: "CLOSE", note: "The guest keeps their stay" }));
      return { moved: false };
  }
}

export const ownerNo = z.object({ why: z.enum(["OVERBOOKED", "REPAIRS", "EMERGENCY", "OTHER"]), note: words }).strict().refine((v) => v.why !== "OTHER" || v.note.length >= 5, "Say what happened.");
/** The first owner gives up a guest they cannot host. Their word is on record, and the guest can choose at once. */
export async function ownerCannotHost(req: Request, bookingId: number, said: z.infer<typeof ownerNo>) {
  await run(req, bookingId, async (db, step, told) => {
    await step({ action: "OPEN", refusal: true, version: await versionOf(db, bookingId), reason: `From the owner: ${OWNER_WHY[said.why]}.${said.note ? ` ${said.note}` : ""}` });
    const c = await db.bookingRelocation.findFirstOrThrow({ where: { bookingId, active: true }, select: { id: true } });
    await auditOrThrow(db, req, OWNER_SAYS, "BOOKING", null, { caseId: c.id, canHost: false }, bookingId);
    await answerGuest(db, told, bookingId, false);
  });
  void askGuest(bookingId);
  void watchMoves(bookingId, Number(req.user?.id));
  void notifyAdmins("stay_move_started", { by: "OWNER", bookingReference: adminBookingReference(bookingId), propertyTitle: await placeOf(bookingId) });
}
/** Tells the guest what the first owner said, while they still have to choose. */
export async function answerGuest(db: Db, told: Told, bookingId: number, canHost: boolean): Promise<boolean> {
  const c = await db.bookingRelocation.findFirst({ where: { bookingId, active: true, status: { in: ["INVESTIGATING", "SEARCHING"] } }, select: { fromTitle: true, booking: { select: { id: true, userId: true, checkIn: true, checkOut: true, roomsQty: true } } } });
  if (c) await tellGuest(db, told, c.booking, c.fromTitle, null, canHost ? "DISPUTED" : "CHOOSE");
  return Boolean(c);
}

/** What a new owner is asked, or answered. Theirs only. */
export async function offerToOwner(ownerId: number, reference: string) {
  if (!isCustomerBookingReference(reference)) return null;
  const rows = await prisma.bookingRelocationOffer.findMany({
    where: { ownerId, createdAt: { gte: new Date(Date.now() - 90 * 86_400_000) }, OR: [{ status: "PENDING" }, { ownerRecordedBy: { not: null } }] }, orderBy: { id: "desc" }, take: 200,
    select: { id: true, status: true, title: true, roomCode: true, guests: true, ownerNet: true, ownerRespondedAt: true, ownerRecordedBy: true, createdAt: true, relocation: { select: { active: true, bookingId: true, booking: { select: { checkIn: true, checkOut: true, roomsQty: true } } } } },
  });
  const row = rows.find((one) => matchesCustomerBookingReference(reference, one.relocation.bookingId));
  if (!row) return null;
  const { booking } = row.relocation, open = row.status === "PENDING" && Boolean(row.relocation.active), said = row.ownerRecordedBy == null ? null : row.status === "OWNER_DECLINED" ? "CANNOT_HOST" : "CAN_HOST";
  return { offerId: row.id, bookingId: row.relocation.bookingId, view: {
    coming: true, place: row.title, guest: `${row.guests} ${row.guests === 1 ? "guest" : "guests"}`, checkIn: booking.checkIn, checkOut: booking.checkOut, rooms: booking.roomsQty, room: row.roomCode, payout: Number(row.ownerNet),
    until: open ? answerBy(row.createdAt, booking.checkIn) : null, said, at: said ? row.ownerRespondedAt : null, open,
  } };
}
export async function newOwnerAnswers(req: Request, bookingId: number, offerId: number, accepted: boolean) {
  await run(req, bookingId, async (db, step) => {
    const offer = await currentOffer(db, bookingId, "PENDING");
    if (offer.id !== offerId || offer.ownerId !== Number(req.user?.id)) throw new MoveConflict(gone);
    await step({ action: "RESPOND", party: "OWNER", accepted, offerId, note: accepted ? "Agreed by the owner in their account" : "Refused by the owner in their account" });
    if (accepted) await finish(db, bookingId, step, offerId);
  });
}
