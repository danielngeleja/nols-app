import { createHash } from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import { adminRecordReferenceOrNull as recordRef } from "./adminRecordReference.js";
import { buildErrorDiagnostic, type ErrorDiagnostic } from "./errorDiagnostics.js";
import { describeDevice } from "./loginDevice.js";
import { getMoneyJobs, type MoneyJob, type MoneyJobKey } from "./moneyJobs.js";
import { fromOwnComputer } from "./ownComputer.js";
import { getObservabilitySummary, watchRoutes } from "./observability.js";
import { PHONE_APPS, type PhoneApp } from "./phoneApps.js";
import { partOfRoute, routeName, type PlatformPart } from "./routeNames.js";
import { normalizeRoute, storablePath } from "./routeShape.js";

/**
 * The state of the platform as an admin reads it: a few parts, and the problems
 * hanging from them. Ten people who met one failing page are one problem with
 * ten people, not ten rows.
 */
const MINUTE = 60_000;
const DAY = 86_400_000;
const ERROR_ACTIONS = ["OBSERVABILITY_5XX_REQUEST", "CLIENT_ERROR", "SERVER_EXCEPTION"];
const ERROR_DAYS = 14;
const ERROR_ROWS = 400;
const ACTIVE_MS = 15 * MINUTE;
/** Nobody has met it for this long: it closes without other proof. */
const FORGOTTEN_MS = 3 * DAY;
/** A pause this long with a good answer in it ends one story and starts another. */
const PAUSE_MS = 60 * MINUTE;
const CACHE_MS = 10_000;

const JOB_PART: Record<MoneyJobKey, PlatformPart> = {
  "payment-attempts": "payments",
  "payment-reconciliation": "payments",
  "long-stay-payments": "payments",
  "payout-release": "payouts",
  "payout-batches": "payouts",
  "payout-reconciliation": "payouts",
  "sales-commission": "partners",
  "tour-completion": "partners",
};

export type ProblemPerson = { name: string; role: string | null; href: string };
export type Problem = {
  key: string;
  kind: "server" | "browser" | "app" | "job";
  part: PlatformPart;
  /** Plain name, or null when the address has none. */
  name: string | null;
  route: string | null;
  state: "active" | "quiet" | "closed";
  /** Met only on a developer's own computer: shown, never counted. */
  local: boolean;
  startedAt: string | null;
  /** False when older failures were not read, so it may have started earlier. */
  startKnown: boolean;
  lastAt: string | null;
  times: number;
  people: number;
  visitors: number;
  known: ProblemPerson[];
  closedAt: string | null;
  closedBy: string | null;
  closeNote: string | null;
  evidence: {
    statusCode: number | null; message: string | null; path: string | null; requestId: string | null;
    release: string | null; stack: string | null; code: string | null; device: string | null; diagnostic: ErrorDiagnostic | null;
  } | null;
};
export type SlowRoute = { route: string; name: string | null; times: number; averageMs: number };
/** One version of a phone app and the phones that opened it in the last 7 days. */
export type AppInUse = { app: string; version: string; phones: number };
export type PartHour = { errors: number; slow: number };
export type PlatformHealth = {
  checkedAt: string;
  api: { averageMs: number; errorRate: number; requests: number };
  database: { answerMs: number };
  /** Failing right now. */
  failing: number;
  /** Went quiet without proof that it works again. */
  toCheck: number;
  /** Who met the failing and the quiet ones. */
  people: number;
  problems: Problem[];
  jobs: Array<MoneyJob & { part: PlatformPart }> | null;
  hours: Record<PlatformPart, PartHour[]> | null;
  slow: SlowRoute[];
  /** Empty until a build that reports is on a phone; null when it could not be read. */
  apps: AppInUse[] | null;
};

type Row = {
  action: string; actorId: number | null; actorRole: string | null; ip: string | null; ua: string | null; afterJson: unknown; createdAt: Date;
  actor?: { id: number; name: string | null; fullName: string | null; role: string } | null;
};
type Failure = { at: number; who: string; route: string | null; row: Row; after: Record<string, unknown> };
type Closing = { at: number; by: string | null; note: string | null };

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const json = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const shaped = (after: Record<string, unknown>) => { const route = text(after.route) ?? text(after.path); return route ? normalizeRoute(route) : null; };
const whoIs = (row: Row, after: Record<string, unknown>) => row.actorId ? `user:${row.actorId}` : text(after.visitor) ? `visitor:${after.visitor}` : `anon:${row.ip}:${row.ua}`;
const iso = (at: number | null | undefined) => (at ? new Date(at).toISOString() : null);

/** The database refused or did not answer in time (Prisma connection and pool errors). */
const databaseFailed = (after: Record<string, unknown>) => /^(P1\d{3}|P2024)$/.test(String(after.code ?? ""));

/** What makes two failures the same problem. */
function sameness(row: Row, after: Record<string, unknown>, route: string | null): string {
  if (row.action === "CLIENT_ERROR") return `${after.app ? "app" : "browser"}|${text(json(after.diagnostic).fingerprint) ?? text(after.message) ?? route}`;
  return databaseFailed(after) ? "database" : `server|${route}`;
}

function closingOf(kind: Problem["kind"], isDatabase: boolean, failures: Failure[], manual: Closing[], goodRoutes: Map<string, number[]>, goodPages: Map<string, number[]>, now: number): Closing | null {
  const last = failures[failures.length - 1].at;
  const byHand = manual.find((closing) => closing.at >= last);
  if (byHand) return byHand;

  const lastOnRoute = new Map<string, number>();
  for (const failure of failures) if (failure.route) lastOnRoute.set(kind !== "server" ? `${failure.who}|${failure.route}` : failure.route, failure.at);
  const good = kind === "server" ? goodRoutes : goodPages;
  const recovered = [...lastOnRoute].map(([key, at]) => good.get(key)?.find((time) => time > at) ?? null);
  // A crash is closed when someone who met it opens that page well again; a
  // route when each failing address answers well; the database when any does.
  const proofs = recovered.filter((at): at is number => at != null);
  const enough = kind !== "server" || isDatabase ? proofs.length > 0 && (isDatabase || Math.max(...proofs) > last) : proofs.length > 0 && proofs.length === recovered.length;
  if (enough) return { at: Math.max(...proofs), by: null, note: null };
  return now - last > FORGOTTEN_MS ? { at: last + FORGOTTEN_MS, by: null, note: "Not met again for 3 days" } : null;
}

function profileHref(userId: number, role: string | null, agentIds: Map<number, number>): string {
  const ref = (kind: Parameters<typeof recordRef>[0], id: number) => encodeURIComponent(String(recordRef(kind, id) ?? ""));
  switch (String(role ?? "").toUpperCase()) {
    case "OWNER": return `/admin/owners/${ref("owner", userId)}`;
    case "DRIVER": return `/admin/drivers/file/${ref("driver", userId)}`;
    case "AGENT": {
      const agentId = agentIds.get(userId);
      return agentId ? `/admin/agents/${ref("agent", agentId)}` : `/admin/management/users?userId=${ref("user", userId)}`;
    }
    case "ADMIN": return `/admin/management/users?userId=${ref("user", userId)}`;
    default: return `/admin/users/${ref("user", userId)}`;
  }
}

async function evidenceOf({ row, after }: Failure): Promise<Problem["evidence"]> {
  const stored = json(after.diagnostic);
  let diagnostic = typeof stored.fingerprint === "string" && Array.isArray(stored.frames) ? stored as unknown as ErrorDiagnostic : null;
  if (!diagnostic && (text(after.stack) || text(after.source))) {
    diagnostic = await buildErrorDiagnostic({
      service: row.action === "CLIENT_ERROR" ? "web" : "api",
      message: after.message as string, stack: after.stack as string, source: after.source as string,
      line: after.line as number, column: after.column as number, release: after.release as string,
    }).catch(() => null);
  }
  const status = Number(after.statusCode);
  return {
    statusCode: Number.isFinite(status) && status > 0 ? status : null,
    message: text(after.message), path: after.path ? storablePath(String(after.path)) : null, requestId: text(after.requestId),
    release: text(after.release), stack: text(after.stack), diagnostic,
    code: text(after.code), device: text(after.os) ?? (row.ua ? describeDevice(row.ua) : null),
  };
}

async function readProblems(now: number): Promise<{ problems: Problem[]; people: number }> {
  const since = new Date(now - ERROR_DAYS * DAY);
  const good = (action: string, take: number) => prisma.auditLog.findMany({
    where: { action, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take,
    select: { action: true, actorId: true, actorRole: true, ip: true, ua: true, afterJson: true, createdAt: true },
  });
  const [errors, routeHealth, pageHealth, closings] = await Promise.all([
    prisma.auditLog.findMany({
      where: { action: { in: ERROR_ACTIONS }, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: ERROR_ROWS,
      include: { actor: { select: { id: true, name: true, fullName: true, role: true } } },
    }) as Promise<Row[]>,
    good("API_ROUTE_HEALTH", 600), good("CLIENT_ROUTE_HEALTH", 600),
    prisma.auditLog.findMany({
      where: { action: "IMPACT_MARK_RESTORED", createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 200,
      include: { actor: { select: { name: true, fullName: true } } },
    }),
  ]);

  const goodRoutes = new Map<string, number[]>(), goodPages = new Map<string, number[]>(), manual = new Map<string, Closing[]>();
  const add = <T>(map: Map<string, T[]>, key: string, value: T) => map.set(key, [...(map.get(key) ?? []), value]);
  // Oldest first, so "the first good answer after it" is a plain search.
  for (const row of [...routeHealth].reverse()) { const route = shaped(json(row.afterJson)); if (route) add(goodRoutes, route, row.createdAt.getTime()); }
  for (const row of [...pageHealth].reverse() as Row[]) {
    const after = json(row.afterJson), route = shaped(after);
    if (route) add(goodPages, `${whoIs(row, after)}|${route}`, row.createdAt.getTime());
  }
  for (const row of [...closings].reverse()) {
    const after = json(row.afterJson);
    if (text(after.impactKey)) add(manual, String(after.impactKey), { at: row.createdAt.getTime(), by: row.actor?.fullName || row.actor?.name || "an admin", note: text(after.note) });
  }

  const groups = new Map<string, Failure[]>();
  for (const row of [...errors].reverse()) {
    const after = json(row.afterJson), route = shaped(after);
    add(groups, sameness(row, after, route), { at: row.createdAt.getTime(), who: whoIs(row, after), route, row, after });
  }
  const oldest = errors.length === ERROR_ROWS ? errors[errors.length - 1].createdAt.getTime() : null;

  const agentUsers = [...new Set(errors.filter((row) => row.actorId && (row.actorRole ?? row.actor?.role) === "AGENT").map((row) => row.actorId as number))];
  const agents: Array<{ id: number; userId: number }> = agentUsers.length ? await prisma.agent.findMany({ where: { userId: { in: agentUsers } }, select: { id: true, userId: true } }) : [];
  const agentIds = new Map(agents.map((agent) => [agent.userId, agent.id] as const));

  const openPeople = new Set<string>();
  const problems = await Promise.all([...groups].map(async ([same, all]): Promise<Problem> => {
    const kind = same.startsWith("browser|") ? "browser" : same.startsWith("app|") ? "app" : "server";
    const key = createHash("sha256").update(same).digest("hex").slice(0, 16);
    const hand = manual.get(`problem:${key}`) ?? [];
    let start = 0;
    for (let i = 1; i < all.length; i += 1) {
      const [before, after] = [all[i - 1].at, all[i].at];
      const between = (at: number) => at > before && at < after;
      const wasGood = after - before > PAUSE_MS && (goodRoutes.get(all[i - 1].route ?? "") ?? []).some(between);
      if (wasGood || hand.some((closing) => between(closing.at)) || after - before > FORGOTTEN_MS) start = i;
    }
    const failures = all.slice(start), last = failures[failures.length - 1];
    const closing = closingOf(kind, same === "database", failures, hand, goodRoutes, goodPages, now);
    const state = closing ? "closed" : now - last.at <= ACTIVE_MS ? "active" : "quiet";
    const routes = [...new Set(failures.map((failure) => failure.route).filter((route): route is string => Boolean(route)))];
    // After a restart nothing remembers what was broken: watch these again, so the next good answer is recorded.
    if (!closing && kind === "server") watchRoutes(routes);

    const known = new Map<number, ProblemPerson>();
    for (const { row } of failures) if (row.actorId && !known.has(row.actorId)) {
      const role = row.actorRole ?? row.actor?.role ?? null;
      known.set(row.actorId, { name: row.actor?.fullName || row.actor?.name || "Signed-in user", role, href: profileHref(row.actorId, role, agentIds) });
    }
    const people = new Set(failures.map((failure) => failure.who));
    const local = failures.every((failure) => fromOwnComputer(failure.after));
    if (!closing && !local) for (const who of people) openPeople.add(who);
    return {
      key, kind, state, local,
      part: same === "database" ? "database" : kind === "browser" ? "website" : kind === "app" ? "apps" : partOfRoute(last.route),
      name: same === "database" ? "Database" : routeName(last.route), route: last.route,
      startedAt: iso(failures[0].at), startKnown: oldest == null || failures[0].at > oldest, lastAt: iso(last.at),
      times: failures.length, people: people.size, visitors: people.size - known.size, known: [...known.values()].slice(0, 6),
      closedAt: iso(closing?.at), closedBy: closing?.by ?? null, closeNote: closing?.note ?? null,
      evidence: closing ? null : await evidenceOf(last),
    };
  }));
  return { problems: problems.filter((problem) => problem.state !== "closed" || Date.parse(problem.closedAt!) > now - DAY), people: openPeople.size };
}

const jobProblem = (job: MoneyJob): Problem => ({
  key: `job-${job.key}`, kind: "job", part: JOB_PART[job.key], name: job.label, route: null, state: "active", local: false,
  startedAt: job.lastGoodAt, startKnown: true, lastAt: job.lastFailureAt, times: 0, people: 0, visitors: 0, known: [], closedAt: null, closedBy: null, closeNote: null,
  evidence: job.problem ? { statusCode: null, message: job.problem, path: null, requestId: null, release: null, stack: null, code: null, device: null, diagnostic: null } : null,
});

/** The last 24 hours of each part and the slow addresses, counted by the database. */
async function readTraffic(now: number): Promise<{ hours: PlatformHealth["hours"]; slow: SlowRoute[] }> {
  try {
    const rows = await prisma.$queryRaw<Array<{ action: string; route: string | null; ago: unknown; n: unknown; total: unknown }>>`
      SELECT action, JSON_UNQUOTE(JSON_EXTRACT(afterJson, '$.route')) AS route, TIMESTAMPDIFF(HOUR, createdAt, ${new Date(now)}) AS ago,
        COUNT(*) AS n, SUM(CAST(JSON_UNQUOTE(JSON_EXTRACT(afterJson, '$.durationMs')) AS DECIMAL(12, 2))) AS total
      FROM auditlog
      WHERE action IN ('OBSERVABILITY_5XX_REQUEST', 'CLIENT_ERROR', 'SERVER_EXCEPTION', 'OBSERVABILITY_SLOW_REQUEST')
        AND createdAt > ${new Date(now - DAY)}
        AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(afterJson, '$.local')), '') <> 'true'
        AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(afterJson, '$.diagnostic.primaryFrame.file')), '') NOT LIKE '%localhost%'
      GROUP BY action, route, ago`;
    const empty = () => Array.from({ length: 24 }, () => ({ errors: 0, slow: 0 }));
    const hours: Record<PlatformPart, PartHour[]> = { website: empty(), apps: empty(), api: empty(), database: empty(), payments: empty(), payouts: empty(), partners: empty() };
    const slow = new Map<string, { times: number; total: number }>();
    for (const row of rows) {
      const route = row.route ? normalizeRoute(row.route) : null, times = Number(row.n);
      const isSlow = row.action === "OBSERVABILITY_SLOW_REQUEST";
      const part = row.action === "CLIENT_ERROR" ? (route?.startsWith("/app/") ? "apps" : "website") : partOfRoute(route);
      // Written while this ran, an event can be a moment "ahead": it belongs to this hour.
      hours[part][23 - Math.min(23, Math.max(0, Number(row.ago)))][isSlow ? "slow" : "errors"] += times;
      if (isSlow && route) {
        const sum = slow.get(route) ?? { times: 0, total: 0 };
        slow.set(route, { times: sum.times + times, total: sum.total + Number(row.total ?? 0) });
      }
    }
    return {
      hours,
      slow: [...slow].map(([route, { times, total }]) => ({ route, name: routeName(route), times, averageMs: Math.round(total / times) }))
        .sort((a, b) => b.times * b.averageMs - a.times * a.averageMs).slice(0, 5),
    };
  } catch (err: any) {
    console.warn("[platform-health] could not read the last 24 hours:", err?.message || err);
    return { hours: null, slow: [] };
  }
}

async function readApps(now: number): Promise<AppInUse[] | null> {
  try {
    const rows = await prisma.$queryRaw<Array<{ app: string; version: string; phones: unknown }>>`
      SELECT JSON_UNQUOTE(JSON_EXTRACT(afterJson, '$.app')) AS app, JSON_UNQUOTE(JSON_EXTRACT(afterJson, '$.release')) AS version,
        COUNT(DISTINCT JSON_UNQUOTE(JSON_EXTRACT(afterJson, '$.visitor'))) AS phones
      FROM auditlog
      WHERE action = 'APP_OPENED_HEALTH' AND createdAt > ${new Date(now - 7 * DAY)}
      GROUP BY app, version`;
    return rows.map((row) => ({ app: PHONE_APPS[row.app as PhoneApp] ?? row.app, version: row.version, phones: Number(row.phones) })).sort((a, b) => b.phones - a.phones).slice(0, 8);
  } catch (err: any) {
    console.warn("[platform-health] could not read the phone apps:", err?.message || err);
    return null;
  }
}

async function readOpenAndClosed(now: number) {
  const [found, jobs] = await Promise.all([readProblems(now), getMoneyJobs(now)]);
  const problems = [...(jobs ?? []).filter((job) => job.state === "failing" || job.state === "stopped").map(jobProblem), ...found.problems];
  const rank = { active: 0, quiet: 1, closed: 2 };
  problems.sort((a, b) => Number(a.local) - Number(b.local) || rank[a.state] - rank[b.state] || b.people - a.people || Date.parse(b.lastAt ?? "") - Date.parse(a.lastAt ?? ""));
  const counted = (state: Problem["state"]) => problems.filter((problem) => problem.state === state && !problem.local).length;
  return { problems, jobs, failing: counted("active"), toCheck: counted("quiet"), people: found.people };
}

/** Several admins and every footer ask at once: one reading serves them all for a few seconds. */
function shared<T>(read: () => Promise<T>) {
  let kept: { at: number; value: Promise<T> } | null = null;
  const get = () => {
    if (!kept || Date.now() - kept.at > CACHE_MS) {
      const value = read();
      kept = { at: Date.now(), value };
      value.catch(() => { if (kept?.value === value) kept = null; });
    }
    return kept.value;
  };
  return Object.assign(get, { forget: () => { kept = null; } });
}

export const getProblems = shared(() => readOpenAndClosed(Date.now()));

export async function getPlatformHealth(): Promise<PlatformHealth> {
  const now = Date.now();
  const [{ problems, jobs, failing, toCheck, people }, traffic, apps, answerMs] = await Promise.all([
    getProblems(), getTraffic(), getApps(),
    (async () => { const start = performance.now(); await prisma.$queryRaw`SELECT 1`; return Math.max(1, Math.round(performance.now() - start)); })(),
  ]);
  const summary = getObservabilitySummary();
  return {
    checkedAt: new Date(now).toISOString(),
    api: { averageMs: Math.round(summary.averageDurationMs), errorRate: summary.errorRate, requests: summary.requestsInWindow },
    database: { answerMs },
    failing, toCheck, people, problems,
    jobs: jobs?.map((job) => ({ ...job, part: JOB_PART[job.key] })) ?? null,
    ...traffic,
    apps,
  };
}
const getTraffic = shared(() => readTraffic(Date.now()));
const getApps = shared(() => readApps(Date.now()));
