// apps/api/src/routes/admin.codeQueue.ts
import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { type AuthedRequest, requireAuth, requireRole } from "../middleware/auth.js";
import { adminBookingReference } from "../lib/adminBookingReference.js";
import { resolveBookingPaymentCaseReference } from "../lib/bookingPaymentCaseReference.js";
import { placeAsk, readQueue } from "../lib/codeQueue.js";
import { maskPhone } from "../lib/guestCodeRequests.js";
import { bookingInclude, describeCase } from "./admin.bookingPaymentCases.js";

/** Reads only. Acting on a row stays with the case and request routes, and their checks. */
const router = Router();
router.use(requireAuth as RequestHandler, requireRole("ADMIN") as RequestHandler);
const db = prisma as any;

const ask = z.object({
  tab: z.enum(["NEEDS", "PROOF", "SENT", "CLOSED"]).default("NEEDS"),
  page: z.coerce.number().int().min(1).max(200).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(15),
  q: z.string().trim().max(80).default(""),
});

router.get("/", (async (req: AuthedRequest, res) => {
  const parsed = ask.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid filters" });
  const { tab, page, pageSize, q } = parsed.data;
  try {
    const caseId = q.startsWith("pc_") ? await resolveBookingPaymentCaseReference(q) : null;
    const { heads, ...rest } = await readQueue(db, { tab, page, size: pageSize, q, caseId });
    const ids = (kind: string) => heads.filter((head) => head.kind === kind).map((head) => head.id);
    const [cases, asks] = await Promise.all([
      ids("CASE").length ? db.bookingPaymentCase.findMany({ where: { id: { in: ids("CASE") } }, include: { booking: { include: bookingInclude } } }) : [],
      ids("ASK").length ? db.guestCodeRequest.findMany({ where: { id: { in: ids("ASK") } }, include: { booking: { select: {
        id: true, status: true, guestName: true, guestPhone: true, totalAmount: true, checkIn: true, checkOut: true, code: { select: { status: true } },
        user: { select: { name: true } }, property: { select: { title: true, owner: { select: { name: true, fullName: true } } } },
      } } } }) : [],
    ]);
    const staff = [...new Set([...cases, ...asks].map((row: any) => row.resolvedById).filter(Boolean))];
    const names = new Map((staff.length ? await db.user.findMany({ where: { id: { in: staff } }, select: { id: true, name: true, fullName: true } }) : []).map((u: any) => [u.id, u.fullName || u.name || "An admin"]));
    const items = heads.map((head) => {
      const row = (head.kind === "CASE" ? cases : asks).find((one: any) => one.id === head.id);
      if (!row) return null; // settled between the two reads
      const { booking } = row, shared = { at: row.createdAt, doneAt: row.resolvedAt ?? null, by: names.get(row.resolvedById) ?? null, bookingRef: adminBookingReference(booking.id), guest: booking.guestName || booking.user?.name || null, place: booking.property?.title ?? "Property removed", amount: Number(booking.totalAmount) || 0, checkIn: booking.checkIn, checkOut: booking.checkOut, phone: maskPhone(booking.guestPhone) };
      if (head.kind === "CASE") { const { reference, stop, why } = describeCase(row); return { kind: "CASE", key: reference, stop, why, ...shared }; }
      const awaiting = ["CONFIRMED", "PENDING_CHECKIN"].includes(booking.status) && booking.code?.status === "ACTIVE", owner = booking.property?.owner;
      return { kind: "ASK", key: String(row.id), ...placeAsk(row.status, awaiting), ...shared, owner: owner?.fullName || owner?.name || null, reason: row.reason, note: row.adminNote, channel: row.channel, sentTo: row.destinationMasked };
    }).filter(Boolean);
    return res.json({ items, page, pageSize, ...rest });
  } catch (error: any) {
    console.error("[code-queue] list failed", error?.message);
    return res.status(500).json({ error: "Could not load the guests waiting for a code" });
  }
}) as RequestHandler);

export default router;
