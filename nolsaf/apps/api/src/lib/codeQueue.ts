// apps/api/src/lib/codeQueue.ts
//
// Guests who paid for a stay and do not have their check-in code. They arrive
// two ways: the guest reports it (a payment case), or the owner asks for the
// code to be sent again (a guest code request). Both are read as one queue.

export type QueueTab = "NEEDS" | "PROOF" | "SENT" | "CLOSED";
export type CaseWhy = "PROOF" | "PAYMENT" | "CANCELLED" | "ROOM" | "REFUND" | "STAY_ENDED" | "NOT_MADE" | "READY" | "WORKING" | "STUCK" | "SENT" | "NOT_PAID";
export type AskWhy = "SAME_CONTACT" | "UNREACHABLE" | "OVER" | "SENT" | "CLOSED";
/** Where the guest is stuck: 0 money, 1 room, 2 code, 3 the guest. 4 when the code arrived. */
export type Stop = 0 | 1 | 2 | 3 | 4;

const DAY = 86_400_000;
/** An action still running after this long is stuck, as in the recover route. */
const STUCK_MS = 10 * 60_000;

export function placeCase(row: { status: string; resolution?: string | null; updatedAt: Date | string; checkOut: Date | string }, evidence: string, now = Date.now()): { stop: Stop; why: CaseWhy } {
  if (row.status === "RESOLVED") return row.resolution === "NOT_PAID" ? { stop: 0, why: "NOT_PAID" } : { stop: 4, why: "SENT" };
  if (row.status === "REPAIRING" || row.status === "SENDING_CODE") return { stop: row.status === "REPAIRING" ? 2 : 3, why: now - new Date(row.updatedAt).getTime() >= STUCK_MS ? "STUCK" : "WORKING" };
  if (row.status === "REFUND_REQUIRED") return { stop: 1, why: "REFUND" };
  if (row.status === "INVENTORY_CONFLICT") return { stop: 1, why: "ROOM" };
  const ended = new Date(row.checkOut).getTime() + DAY <= now;
  if (evidence === "CODE_READY") return ended ? { stop: 1, why: "STAY_ENDED" } : { stop: 3, why: "READY" };
  if (evidence === "PAID_NEEDS_REPAIR" || evidence === "VERIFIED_EVENT") return ended ? { stop: 1, why: "STAY_ENDED" } : { stop: 2, why: "NOT_MADE" };
  if (evidence === "CLOSED_BOOKING") return { stop: 0, why: "CANCELLED" };
  return { stop: 0, why: row.status === "UNVERIFIED_REPORT" ? "PROOF" : "PAYMENT" };
}

export function placeAsk(status: string, awaitingCheckIn: boolean): { stop: Stop; why: AskWhy } {
  if (status === "SENT" || status === "RESOLVED") return { stop: 4, why: "SENT" };
  if (status === "REJECTED") return { stop: 3, why: "CLOSED" };
  return { stop: 3, why: !awaitingCheckIn ? "OVER" : status === "NEEDS_REVIEW" ? "SAME_CONTACT" : "UNREACHABLE" };
}

const CASES: Record<QueueTab, object> = {
  NEEDS: { status: { notIn: ["RESOLVED", "UNVERIFIED_REPORT"] } },
  PROOF: { status: "UNVERIFIED_REPORT" },
  // A plain "not" would drop rows where no resolution was saved.
  SENT: { status: "RESOLVED", OR: [{ resolution: null }, { resolution: { not: "NOT_PAID" } }] },
  CLOSED: { status: "RESOLVED", resolution: "NOT_PAID" },
};
const ASKS: Record<QueueTab, string[]> = { NEEDS: ["NEEDS_REVIEW", "UNREACHABLE"], PROOF: [], SENT: ["SENT", "RESOLVED"], CLOSED: ["REJECTED"] };

/** Either table may be missing on a database that is behind; the other still shows. */
const missing = (error: any) => ["P2021", "P2022"].includes(error?.code);

export type QueueHead = { kind: "CASE" | "ASK"; id: number; at: Date };

/** One page of the joined queue: the longest wait first, or the latest first once done. */
export async function readQueue(db: any, ask: { tab: QueueTab; page: number; size: number; q: string; caseId?: number | null }, now = new Date()): Promise<{ heads: QueueHead[]; total: number; counts: Record<QueueTab, number>; week: number; pending: boolean }> {
  const { tab, page, size, q } = ask, done = tab === "SENT" || tab === "CLOSED", order = done ? "desc" : "asc";
  let pending = false;
  const safe = <T,>(work: Promise<T>, none: T): Promise<T> => work.catch((error) => { if (!missing(error)) throw error; pending = true; return none; });
  const named = [{ booking: { is: { guestName: { contains: q } } } }, { booking: { is: { property: { is: { title: { contains: q } } } } } }];
  const cases = { AND: [CASES[tab], ...(q ? [{ OR: [...(ask.caseId ? [{ id: ask.caseId }] : []), { customerReference: { contains: q } }, ...named] }] : [])] };
  const asks = { AND: [{ status: { in: ASKS[tab] } }, ...(q ? [{ OR: named }] : [])] };
  const by = done ? "updatedAt" : "createdAt", some = { orderBy: [{ [by]: order }, { id: order }], take: page * size, select: { id: true, [by]: true } }, since = { gte: new Date(now.getTime() - 7 * DAY) };
  const [caseRows, askRows, caseTotal, askTotal, caseGroups, askGroups, notPaid, caseWeek, askWeek] = await Promise.all([
    safe(db.bookingPaymentCase.findMany({ where: cases, ...some }), [] as any[]), safe(db.guestCodeRequest.findMany({ where: asks, ...some }), [] as any[]),
    safe(db.bookingPaymentCase.count({ where: cases }), 0), safe(db.guestCodeRequest.count({ where: asks }), 0),
    safe(db.bookingPaymentCase.groupBy({ by: ["status"], _count: { _all: true } }), [] as any[]), safe(db.guestCodeRequest.groupBy({ by: ["status"], _count: { _all: true } }), [] as any[]),
    safe(db.bookingPaymentCase.count({ where: CASES.CLOSED }), 0),
    safe(db.bookingPaymentCase.count({ where: { AND: [CASES.SENT, { resolvedAt: since }] } }), 0), safe(db.guestCodeRequest.count({ where: { status: { in: ASKS.SENT }, updatedAt: since } }), 0),
  ]) as any[];
  const heads = [...caseRows.map((r: any) => ({ kind: "CASE" as const, id: r.id, at: r[by] })), ...askRows.map((r: any) => ({ kind: "ASK" as const, id: r.id, at: r[by] }))]
    .sort((a, b) => (done ? -1 : 1) * (+a.at - +b.at)).slice((page - 1) * size, page * size);
  const of = (groups: any[], keep: (status: string) => boolean) => groups.filter((g) => keep(g.status)).reduce((sum, g) => sum + Number(g._count._all), 0);
  return {
    heads, total: caseTotal + askTotal, week: caseWeek + askWeek, pending,
    counts: {
      NEEDS: of(caseGroups, (s) => s !== "RESOLVED" && s !== "UNVERIFIED_REPORT") + of(askGroups, (s) => ASKS.NEEDS.includes(s)),
      PROOF: of(caseGroups, (s) => s === "UNVERIFIED_REPORT"),
      SENT: of(caseGroups, (s) => s === "RESOLVED") - notPaid + of(askGroups, (s) => ASKS.SENT.includes(s)),
      CLOSED: notPaid + of(askGroups, (s) => ASKS.CLOSED.includes(s)),
    },
  };
}
