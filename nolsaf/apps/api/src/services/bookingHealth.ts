import { prisma } from "@nolsaf/prisma";
import { adminRecordReferenceOrNull as recordRef, type AdminRecordKind } from "../lib/adminRecordReference.js";
import { cancellationOf } from "../lib/longStay/revenueFigures.js";
import { HEALTH_KINDS, HEALTH_STEPS, eventHealth, groupHealth, stayHealth, tenancyHealth, tourHealth, tripHealth, type Health, type HealthKind, type HealthStep } from "../lib/bookingHealth.js";

/** The newest bookings of each kind that one check reads. */
const LIMIT = 5000;
const KEEP_MS = 30_000;

/** One checked booking. `id` and `userId` stay on the server; `find` is what search looks through. */
export type CheckedBooking = Health & { kind: HealthKind; id: number; userId: number | null; code: string | null; title: string; who: string | null; createdAt: Date; href: string; find: string };
export type HealthCheck = { checkedAt: Date; bookings: CheckedBooking[]; capped: HealthKind[] };

const newest = { orderBy: { createdAt: "desc" as const }, take: LIMIT };
const person = { select: { id: true, name: true, email: true } } as const;
const at = (kind: AdminRecordKind, id: number) => recordRef(kind, id) ?? id;
const isClaim = (number: string | null) => String(number ?? "").startsWith("OINV-");
const place = (...parts: Array<string | null | undefined>) => parts.find(Boolean);

async function read(): Promise<HealthCheck> {
  const now = new Date();
  const [stays, groups, tours, trips, tenancies, events] = await Promise.all([
    prisma.booking.findMany({
      ...newest,
      select: {
        id: true, status: true, checkIn: true, checkOut: true, guestName: true, createdAt: true, updatedAt: true, property: { select: { title: true } }, user: person,
        code: { select: { codeVisible: true, status: true } },
        invoices: { orderBy: { issuedAt: "desc" }, select: { invoiceNumber: true, status: true, receiptNumber: true, paidAt: true, updatedAt: true } },
        payoutReleases: { orderBy: { id: "desc" }, take: 1, select: { status: true, lane: true } },
        cancellationRequests: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true } },
      },
    }),
    prisma.groupBooking.findMany({
      ...newest,
      select: {
        id: true, status: true, groupType: true, toRegion: true, checkOut: true, checkedInAt: true, createdAt: true, updatedAt: true, user: person, confirmedPropertyId: true, paymentMode: true,
        depositAmount: true, depositPaid: true, depositPaidAt: true, depositDueAt: true, refundStatus: true, refundAmount: true, refundRetainedAmount: true, ownerPayoutStatus: true, confirmedProperty: { select: { title: true } },
      },
    }),
    prisma.tourBooking.findMany({
      ...newest,
      select: {
        id: true, bookingCode: true, title: true, guestName: true, guestEmail: true, customerId: true, status: true, paymentStatus: true, payoutStatus: true, paidAt: true, startDate: true, endDate: true, createdAt: true, updatedAt: true,
        cases: { where: { type: "CANCELLATION" }, orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true } },
      },
    }),
    prisma.transportBooking.findMany({
      ...newest,
      select: { id: true, tripCode: true, status: true, paymentStatus: true, paymentRef: true, driverId: true, scheduledDate: true, pickupTime: true, fromDistrict: true, fromRegion: true, toDistrict: true, toRegion: true, createdAt: true, updatedAt: true, user: person, property: { select: { title: true } }, payout: { select: { status: true } } },
    }),
    prisma.tenancy.findMany({
      ...newest,
      select: { id: true, publicRef: true, status: true, paidAt: true, moveInDate: true, moveInConfirmedAt: true, balanceMismatch: true, payoutStatus: true, cancelledAt: true, disputedAt: true, termsSnapshot: true, createdAt: true, updatedAt: true, tenant: person, property: { select: { title: true } } },
    }),
    prisma.eventHireRequest
      .findMany({ ...newest, select: { id: true, reference: true, status: true, endsAt: true, createdAt: true, updatedAt: true, client: person, property: { select: { title: true } }, booking: { select: { reference: true, status: true, paidAt: true, payoutStatus: true, depositStatus: true, settlementPreparedAt: true, updatedAt: true } } } })
      // Event hire may not be migrated on this database yet: then there is nothing to check.
      .catch((err: any) => { if (["P2021", "P2022"].includes(err?.code)) return []; throw err; }),
  ]);

  const bookings: CheckedBooking[] = [];
  const add = (health: Health, row: Omit<CheckedBooking, keyof Health | "find"> & { email?: string | null }) => {
    const { email, ...rest } = row;
    bookings.push({ ...health, ...rest, find: [row.code, row.title, row.who, email].filter(Boolean).join(" ").toLowerCase() });
  };

  /** A trip sold with a stay carries BOOKING:<id> until the stay's payment switches it on. */
  const paidStays = new Set<number>();
  for (const row of stays) {
    // An owner's claim repeats the guest's invoice under OINV; it must never stand for the guest's payment.
    const guest = row.invoices.filter((invoice) => !isClaim(invoice.invoiceNumber));
    const invoice = guest.find((one) => one.status === "PAID" || one.status === "CUSTOMER_PAID") ?? guest[0] ?? null;
    if (invoice && ["PAID", "CUSTOMER_PAID"].includes(invoice.status)) paidStays.add(row.id);
    const kase = row.cancellationRequests[0], release = row.payoutReleases[0];
    add(stayHealth({ ...row, invoice, codeStatus: row.code?.status ?? null, caseStatus: kase?.status ?? null, claimStatus: row.invoices.find((one) => isClaim(one.invoiceNumber))?.status ?? null, releaseStatus: release?.status ?? null, releaseLane: release?.lane ?? null }, now), {
      kind: "stays", id: row.id, userId: row.user?.id ?? null, code: row.code?.codeVisible ?? null, title: row.property?.title ?? "Stay", who: row.user?.name || row.guestName || null, email: row.user?.email, createdAt: row.createdAt,
      href: kase ? `/admin/cancellations/${at("cancellation", kase.id)}` : `/admin/bookings/${at("booking", row.id)}`,
    });
  }
  for (const row of groups) {
    add(groupHealth({ status: row.status, mode: row.paymentMode, deposit: Number(row.depositAmount ?? 0), paid: row.depositPaid, paidAt: row.depositPaidAt, dueAt: row.depositDueAt, hasProperty: Boolean(row.confirmedPropertyId), checkOut: row.checkOut, arrivedAt: row.checkedInAt, refundStatus: row.refundStatus, refundDecided: row.refundStatus !== "NONE" || row.refundAmount != null || row.refundRetainedAmount != null, payoutStatus: row.ownerPayoutStatus, updatedAt: row.updatedAt }, now), {
      kind: "groupStays", id: row.id, userId: row.user?.id ?? null, code: null, title: row.confirmedProperty?.title ?? `Group to ${row.toRegion}`, who: row.user?.name ?? null, email: row.user?.email, createdAt: row.createdAt,
      href: `/admin/group-stays/bookings?bookingId=${at("group-stay", row.id)}`,
    });
  }
  for (const row of tours) {
    const kase = row.cases[0];
    add(tourHealth({ status: row.status, payment: row.paymentStatus, paidAt: row.paidAt, endDate: row.endDate ?? row.startDate, payoutStatus: row.payoutStatus, caseStatus: kase?.status ?? null, updatedAt: row.updatedAt }, now), {
      kind: "tours", id: row.id, userId: row.customerId, code: row.bookingCode, title: row.title || "Tour", who: row.guestName, email: row.guestEmail, createdAt: row.createdAt,
      href: kase ? `/admin/cancellations/tours/${at("tour-case", kase.id)}` : `/admin/agents/tour-bookings?booking=${encodeURIComponent(row.bookingCode)}`,
    });
  }
  for (const row of trips) {
    const stay = Number(/^BOOKING:(\d+)$/.exec(row.paymentRef ?? "")?.[1] ?? 0);
    add(tripHealth({ status: row.status, payment: row.paymentStatus ?? "", stayPaid: paidStays.has(stay), hasDriver: Boolean(row.driverId), at: row.pickupTime ?? row.scheduledDate, payoutStatus: row.payout?.status ?? null, updatedAt: row.updatedAt }, now), {
      kind: "transport", id: row.id, userId: row.user?.id ?? null, code: row.tripCode, who: row.user?.name ?? null, email: row.user?.email, createdAt: row.createdAt,
      title: `${place(row.fromDistrict, row.fromRegion) ?? "Pick-up"} to ${place(row.property?.title, row.toDistrict, row.toRegion) ?? "drop-off"}`,
      href: `/admin/drivers/trips${row.tripCode ? `?q=${encodeURIComponent(row.tripCode)}` : ""}`,
    });
  }
  for (const row of tenancies) {
    add(tenancyHealth({ status: row.status, paidAt: row.paidAt, moveIn: row.moveInDate, movedInAt: row.moveInConfirmedAt, mismatch: row.balanceMismatch, payoutStatus: row.payoutStatus, cancelledAt: row.cancelledAt, refundSplit: Boolean(cancellationOf(row)), disputedAt: row.disputedAt, updatedAt: row.updatedAt }, now), {
      kind: "longStays", id: row.id, userId: row.tenant?.id ?? null, code: row.publicRef, title: row.property.title, who: row.tenant?.name ?? null, email: row.tenant?.email, createdAt: row.createdAt,
      href: `/admin/long-stay/tenancies?view=all&ref=${encodeURIComponent(row.publicRef)}`,
    });
  }
  for (const row of events) {
    const booking = row.booking;
    add(eventHealth({ status: booking?.status ?? row.status, paidAt: booking?.paidAt, endsAt: row.endsAt, payoutStatus: booking?.payoutStatus ?? null, depositStatus: booking?.depositStatus ?? null, settledAt: booking?.settlementPreparedAt, updatedAt: booking?.updatedAt ?? row.updatedAt }, now), {
      kind: "eventHire", id: row.id, userId: row.client?.id ?? null, code: booking?.reference ?? row.reference, title: row.property.title, who: row.client?.name ?? null, email: row.client?.email, createdAt: row.createdAt,
      href: booking ? `/admin/event-hire/bookings?eventBooking=${encodeURIComponent(booking.reference)}` : "/admin/event-hire/requests",
    });
  }

  bookings.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const sizes: Record<HealthKind, number> = { stays: stays.length, groupStays: groups.length, tours: tours.length, transport: trips.length, longStays: tenancies.length, eventHire: events.length };
  return { checkedAt: now, bookings, capped: HEALTH_KINDS.filter((kind) => sizes[kind] >= LIMIT) };
}

let kept: { at: number; check: Promise<HealthCheck> } | null = null;
/** Checks every booking of every kind. Two askers within half a minute share one check. */
export function checkBookings(fresh = false): Promise<HealthCheck> {
  if (!fresh && kept && Date.now() - kept.at < KEEP_MS) return kept.check;
  const check = read(), mine = { at: Date.now(), check };
  kept = mine;
  check.catch(() => { if (kept === mine) kept = null; });
  return check;
}

export type HealthAsk = { kind?: string; step?: string; only?: string; q?: string; page?: number; size: number };
/** The counts are for every checked booking; the list is what was asked for, problems first. */
export function healthPage(check: HealthCheck, ask: HealthAsk) {
  const kinds = Object.fromEntries(HEALTH_KINDS.map((kind) => [kind, { total: 0, problems: 0 }])) as Record<HealthKind, { total: number; problems: number }>;
  const steps = Object.fromEntries(HEALTH_STEPS.map((step) => [step, { done: 0, now: 0, problems: 0 }])) as Record<HealthStep, { done: number; now: number; problems: number }>;
  let problems = 0;
  for (const row of check.bookings) {
    kinds[row.kind].total += 1;
    if (row.problems.length) { kinds[row.kind].problems += 1; problems += 1; }
    // The steps speak for the kind that is open, so the line and the list agree.
    if (HEALTH_KINDS.includes(ask.kind as HealthKind) && row.kind !== ask.kind) continue;
    for (const step of HEALTH_STEPS) {
      const { state } = row.steps[step];
      if (state === "done" || state === "now") steps[step][state] += 1;
      if (row.problems.some((problem) => problem.step === step)) steps[step].problems += 1;
    }
  }
  const q = String(ask.q ?? "").trim().toLowerCase().slice(0, 120);
  const found = check.bookings.filter((row) =>
    (!ask.kind || row.kind === ask.kind)
    && (ask.only !== "problems" || row.problems.length > 0)
    && (!ask.step || row.problems.some((problem) => problem.step === ask.step))
    && (!q || row.find.includes(q)));
  found.sort((a, b) => Number(b.problems.length > 0) - Number(a.problems.length > 0));
  const pages = Math.max(1, Math.ceil(found.length / ask.size)), page = Math.min(Math.max(1, ask.page ?? 1), pages);
  return {
    checkedAt: check.checkedAt, total: check.bookings.length, problems, kinds, steps, capped: check.capped, found: found.length, page,
    items: found.slice((page - 1) * ask.size, page * ask.size).map(({ id: _id, userId: _userId, find: _find, ...row }) => row),
  };
}
