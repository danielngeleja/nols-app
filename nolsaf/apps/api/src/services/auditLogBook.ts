import { nameActivity, type ActivityItem } from "../lib/adminActivityFeed.js";
import { adminRecordReferenceOrNull } from "../lib/adminRecordReference.js";
import { auditFacts, type AuditFact } from "../lib/auditFacts.js";
import { readTrail, type TrailRow } from "../lib/auditTrail.js";
import { describeDevice } from "../lib/loginDevice.js";

export const AUDIT_AREAS = ["access", "taken", "money", "places", "people", "sales", "rest"] as const;
export type AuditArea = (typeof AUDIT_AREAS)[number];
const has = (words: string) => new RegExp(`(^|_)(${words})(_|$)`);
const TAKEN = has("EXPORT|EXPORTED|PRINT|PRINTED|VIEW|VIEWED|LOOKUP"), ACCESS = has("LOGIN|LOGOUT|OTP|PASSKEY|PASSWORD|2FA|MFA|SECURITY|IMPERSONATE|SESSION|SIGN|RECOVERY|CREDENTIAL|CREDENTIALS|AUDIT|KEY|ADMIN_USER|ADMIN_EMAIL|FINANCE_ROLE"), MONEY = has("PAYMENT|PAYMENTS|PAYOUT|PAID|PAY|INVOICE|REFUND|WITHDRAWAL|COMMISSION|DISBURSEMENT|EXPENSE|PAYROLL|PAYSLIP|FEE|FX|BONUS|SETTLEMENT|CREDIT|PRICE|RENT|TAX|AMOUNT"), SALES = has("SALES|AGENCY"), PLACES = has("PROPERTY|LISTING|LONG_STAY|NRMS|KARIBU|VENUE|VENUES|BOOKING"), PEOPLE = has("USER|OWNER|DRIVER|AGENT|KYC|CUSTOMER|EMPLOYEE|JOB|OPERATOR|ACCOUNT|GUEST|PARTNER");
/** What an action touched. Taking records out and getting in come first: those are what an audit looks for. */
export function auditArea(action: string): AuditArea {
  const word = String(action).toUpperCase();
  return TAKEN.test(word) ? "taken" : ACCESS.test(word) ? "access" : MONEY.test(word) ? "money" : SALES.test(word) ? "sales" : PLACES.test(word) ? "places" : PEOPLE.test(word) ? "people" : "rest";
}

export const AUDIT_PERIODS: Record<string, number | null> = { week: 7, month: 30, quarter: 90, year: 365, all: null };
export type BookAsk = { period?: string; area?: string; who?: string; day?: string; q?: string; page?: number; size: number };
type Entry = ActivityItem & { area: AuditArea; sealed: boolean };
type Full = Entry & { facts: AuditFact[]; ip: string | null; device: string | null; keptUntil: Date | null; held: boolean };
/** Newest rows read from each table. Past this the answer says it was cut. */
export const BOOK_LIMIT = 5_000;
const DAY = 86_400_000, EAT = 3 * 3_600_000;
const dayOf = (at: Date) => new Date(at.getTime() + EAT).toISOString().slice(0, 10);

async function choose(db: any, viewerId: number, ask: BookAsk, now: Date) {
  const period = ask.period && ask.period in AUDIT_PERIODS ? ask.period : "month", days = AUDIT_PERIODS[period], byMonth = !days || days > 90, today = Date.parse(dayOf(now)) - EAT, from = days ? new Date(today - (days - 1) * DAY) : undefined;
  const q = String(ask.q ?? "").trim().toLowerCase().slice(0, 120), { rows, capped } = await readTrail(db, { from, take: BOOK_LIMIT, details: Boolean(q) });
  // People are named by reference, so the address and the choices never carry a row number.
  const tally = new Map<number | null, number>();
  for (const row of rows) tally.set(row.adminId, (tally.get(row.adminId) ?? 0) + 1);
  const ids = [...tally.keys()].filter((id): id is number => id != null), users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, name: true } }) : [], names = new Map<number, string>(users.map((one: any) => [one.id, one.fullName || one.name || "An admin"])), refOf = (id: number | null) => (id == null ? "system" : adminRecordReferenceOrNull("user", id) ?? "unknown");
  const people = [...tally].map(([id, count]) => ({ ref: refOf(id), name: id == null ? "NoLSAF" : id === viewerId ? "You" : names.get(id) ?? "A removed admin", count })).sort((a, b) => b.count - a.count);
  let kept = rows;
  if (q) {
    const named = await nameActivity(db, viewerId, rows);
    kept = rows.filter((row, i) => {
      const { by, subject } = named[i], who = row.adminId == null ? "nolsaf system" : [names.get(row.adminId), by?.me && "you"].filter(Boolean).join(" ");
      // Only what a reader may see is searched, so a hidden value cannot be guessed letter by letter.
      return [row.action.replace(/_/g, " "), who, subject?.name, ...auditFacts({ details: row.details, before: row.before }).flatMap((fact) => [fact.label, fact.was, fact.now])].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
  }
  const who = ask.who && people.some((one) => one.ref === ask.who) ? ask.who : null, area = AUDIT_AREAS.find((one) => one === ask.area) ?? null, slot = (at: Date) => (byMonth ? dayOf(at).slice(0, 7) : dayOf(at)), day = ask.day && /^\d{4}-\d{2}(-\d{2})?$/.test(ask.day) ? ask.day : null;
  if (who) kept = kept.filter((row) => refOf(row.adminId) === who);
  return { period, from, byMonth, capped, people, kept, area, day, slot, inArea: (row: TrailRow) => !area || auditArea(row.action) === area, inDay: (row: TrailRow) => !day || slot(row.createdAt) === day };
}

/** The bars a reader sees: every day or month of the period, empty ones too. */
function bars(rows: TrailRow[], byMonth: boolean, slot: (at: Date) => string, from: Date | undefined, now: Date) {
  const count = new Map<string, number>();
  for (const row of rows) count.set(slot(row.createdAt), (count.get(slot(row.createdAt)) ?? 0) + 1);
  const start = from ?? rows[rows.length - 1]?.createdAt ?? now, all: Array<{ key: string; count: number }> = [], add = (key: string) => all.push({ key, count: count.get(key) ?? 0 });
  if (byMonth) for (let [year, month] = dayOf(start).split("-").map(Number); `${year}-${String(month).padStart(2, "0")}` <= dayOf(now).slice(0, 7); month === 12 ? (year += 1, month = 1) : (month += 1)) add(`${year}-${String(month).padStart(2, "0")}`);
  else for (let at = start.getTime(); dayOf(new Date(at)) <= dayOf(now); at += DAY) add(dayOf(new Date(at)));
  return all;
}

/** Details are read only for the rows that will be shown. */
async function openRows(db: any, viewerId: number, rows: TrailRow[]): Promise<Full[]> {
  const adminIds = rows.flatMap((row) => row.from.admin ?? []), logIds = rows.flatMap((row) => row.from.log ?? []);
  const [admin, log] = await Promise.all([
    adminIds.length ? db.adminAudit.findMany({ where: { id: { in: adminIds } }, select: { id: true, details: true, expiresAt: true, legalHoldAt: true } }) : [],
    logIds.length ? db.auditLog.findMany({ where: { id: { in: logIds } }, select: { id: true, beforeJson: true, afterJson: true, ip: true, ua: true, expiresAt: true, legalHoldAt: true } }) : [],
  ]);
  const adminById = new Map<number, any>(admin.map((one: any) => [one.id, one])), logById = new Map<string, any>(log.map((one: any) => [String(one.id), one]));
  const full = rows.map((row) => { const old = adminById.get(row.from.admin ?? 0), one = logById.get(String(row.from.log)); return { row: { ...row, details: one ? one.afterJson ?? old?.details : old?.details }, old, one }; });
  const named = await nameActivity(db, viewerId, full.map((one) => ({ ...one.row, details: one.old && one.one ? { ...asRecord(one.old.details), ...asRecord(one.one.afterJson) } : one.row.details })));
  return full.map(({ row, old, one }, i) => ({
    ...named[i], area: auditArea(row.action), sealed: Boolean(row.sealed), facts: auditFacts({ details: old?.details, before: one?.beforeJson, after: one?.afterJson }),
    ip: one?.ip ?? null, device: one?.ua ? describeDevice(one.ua) : null, keptUntil: (one ?? old)?.expiresAt ?? null, held: Boolean(one?.legalHoldAt ?? old?.legalHoldAt),
  }));
}
const asRecord = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;

export async function auditBook(db: any, viewerId: number, ask: BookAsk, now = new Date()) {
  const { period, from, byMonth, capped, people, kept, area, day, slot, inArea, inDay } = await choose(db, viewerId, ask, now);
  const areas = Object.fromEntries(AUDIT_AREAS.map((one) => [one, 0])) as Record<AuditArea, number>;
  for (const row of kept) if (inDay(row)) areas[auditArea(row.action)] += 1;
  const found = kept.filter((row) => inArea(row) && inDay(row)), pages = Math.max(1, Math.ceil(found.length / ask.size)), page = Math.min(Math.max(1, Math.floor(ask.page ?? 1) || 1), pages);
  return { period, byMonth, capped, people, area, day, areas, bars: bars(kept.filter(inArea), byMonth, slot, from, now), found: found.length, page, items: await openRows(db, viewerId, found.slice((page - 1) * ask.size, page * ask.size)) };
}
/** The same choice as on the page, every row of it. */
export async function auditBookRows(db: any, viewerId: number, ask: BookAsk, now = new Date()) {
  const { capped, kept, inArea, inDay } = await choose(db, viewerId, ask, now), found = kept.filter((row) => inArea(row) && inDay(row));
  const items: Full[] = [];
  for (let at = 0; at < found.length; at += 500) items.push(...await openRows(db, viewerId, found.slice(at, at + 500)));
  return { capped, items };
}
