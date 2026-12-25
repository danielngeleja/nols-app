// apps/api/src/lib/ownersSheet.ts
//
// One rule for which owners a filter means, shared by the admin list, the
// picture above it and the file it downloads.

/** A live merchant link whose merchant holds an ACTIVE provider account: the only state in which money can move. */
export const LIVE_PAYMENT_LINK = { effectiveTo: null, merchant: { providerAccounts: { some: { status: "ACTIVE" } } } } as const;
const ON_NRMS = { nrmsActivatedAt: { not: null } }, TAKES_MONEY = { merchantLinks: { some: LIVE_PAYMENT_LINK } };

// A deleted account keeps its row, so its past stays and payouts still have an owner.
const GONE_MAIL = { endsWith: ".invalid" };
export const DELETED = { OR: [{ deletedAt: { not: null } }, { email: GONE_MAIL }] };
/** An owner without an email is still here: `NOT LIKE` alone would drop them. */
export const HERE = { deletedAt: null, OR: [{ email: null }, { NOT: { email: GONE_MAIL } }] };
export const isDeleted = (row: { deletedAt?: Date | null; email?: string | null }) => Boolean(row.deletedAt) || String(row.email ?? "").endsWith(".invalid");

const KYC = ["PENDING_KYC", "APPROVED_KYC", "REJECTED_KYC"];
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
/** A chosen day is a day in Tanzania, and the last day counts in full. */
const dayStart = (value: unknown) => { const day = text(value).slice(0, 10), at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00+03:00`) : null; return at && !Number.isNaN(+at) ? at : null; };

export function ownersWhere(query: Record<string, unknown>) {
  const all: any[] = [{ role: "OWNER" }], q = text(query.q).slice(0, 120);
  if (q) { const has = { contains: q }; all.push({ OR: [{ name: has }, { fullName: has }, { email: has }, { phone: has }] }); }

  // `status` is the older single filter; `account` and `kyc` can be used together.
  const status = text(query.status).toUpperCase(), account = text(query.account).toUpperCase() || status, kyc = text(query.kyc).toUpperCase() || status;
  if (account === "SUSPENDED") all.push({ suspendedAt: { not: null } }, HERE);
  else if (account === "ACTIVE") all.push({ suspendedAt: null }, HERE);
  else if (account === "DELETED") all.push(DELETED);
  if (KYC.includes(kyc)) all.push({ kycStatus: kyc });
  else if (kyc === "NONE") all.push({ kycStatus: null });

  if (text(query.assignable) === "true") all.push({ suspendedAt: null }, HERE, { OR: [{ isDisabled: null }, { isDisabled: false }] });

  const from = dayStart(query.from), to = dayStart(query.to);
  if (from) all.push({ createdAt: { gte: from } });
  if (to) all.push({ createdAt: { lt: new Date(+to + 86_400_000) } });

  const some = (value: unknown, match: object) => { const v = text(value).toLowerCase(); if (v === "yes") all.push({ properties: { some: match } }); else if (v === "no") all.push({ properties: { none: match } }); };
  some(query.nrms, ON_NRMS); some(query.payments, TAKES_MONEY); some(query.properties, {});
  return { AND: all };
}

export function ownersOrder(query: Record<string, unknown>) {
  const dir = text(query.sortDir) === "asc" ? "asc" as const : "desc" as const, last = { id: "desc" as const };
  switch (text(query.sortBy)) {
    case "name": return [{ name: dir }, last];
    case "createdAt": return [{ createdAt: dir }, last];
    case "properties": return [{ properties: { _count: dir } }, last];
    default: return [last];
  }
}

/** The figures over the list. A count that fails is an error, never a zero. */
export async function countOwners(db: any) {
  const count = (query: Record<string, unknown>) => db.user.count({ where: ownersWhere(query) });
  const [all, active, suspended, deleted, pending, approved, rejected, places, nrms, payments, noPayment] = await Promise.all([
    count({}), count({ account: "ACTIVE" }), count({ account: "SUSPENDED" }), count({ account: "DELETED" }), count({ kyc: "PENDING_KYC" }), count({ kyc: "APPROVED_KYC" }), count({ kyc: "REJECTED_KYC" }), count({ properties: "yes" }),
    count({ nrms: "yes" }), count({ payments: "yes" }), count({ nrms: "yes", payments: "no" }),
  ]);
  return { "": all, ACTIVE: active, SUSPENDED: suspended, DELETED: deleted, PENDING_KYC: pending, APPROVED_KYC: approved, REJECTED_KYC: rejected, HAS_PLACES: places, NRMS_ACTIVE: nrms, PAYMENTS_ACTIVE: payments, NRMS_NO_PAYMENTS: noPayment };
}

/** The last twelve months in Tanzania, oldest first, as the first and last day of each. */
export function lastMonths(now = new Date()) {
  const here = new Date(+now + 3 * 3_600_000), day = (at: number) => new Date(at).toISOString().slice(0, 10);
  return Array.from({ length: 12 }, (_, i) => { const m = here.getUTCMonth() - 11 + i, y = here.getUTCFullYear(); return { from: day(Date.UTC(y, m, 1)), to: day(Date.UTC(y, m + 1, 0)) }; });
}
/** How many owners joined in each of those months, by the same rule the date filter uses. */
export const joinedByMonth = (db: any, now = new Date()) => Promise.all(lastMonths(now).map(async (month) => ({ ...month, count: await db.user.count({ where: ownersWhere(month) }) as number })));

/** What each owner on this page has: places, NRMS, and a way to be paid. */
export async function ownerFacts(db: any, ids: number[]) {
  if (!ids.length) return { places: new Map<number, number>(), nrms: new Set<number>(), paying: new Set<number>(), first: new Map<number, any>() };
  const owned = { ownerId: { in: ids } }, one = { select: { ownerId: true }, distinct: ["ownerId"] };
  const [places, nrms, paying, first] = await Promise.all([
    db.property.groupBy({ by: ["ownerId"], where: owned, _count: { _all: true } }), db.property.findMany({ where: { ...owned, ...ON_NRMS }, ...one }), db.property.findMany({ where: { ...owned, ...TAKES_MONEY }, ...one }),
    db.property.findMany({ where: owned, select: { ownerId: true, regionName: true, regionId: true, district: true }, distinct: ["ownerId"], orderBy: { id: "asc" } }),
  ]);
  const set = (rows: any[]) => new Set<number>(rows.map((row) => row.ownerId));
  return { places: new Map<number, number>(places.map((row: any) => [row.ownerId, row._count._all])), nrms: set(nrms), paying: set(paying), first: new Map<number, any>(first.map((row: any) => [row.ownerId, row])) };
}
