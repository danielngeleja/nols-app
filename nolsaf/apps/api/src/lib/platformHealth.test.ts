import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ auditLog: { findMany: vi.fn() }, agent: { findMany: vi.fn(async () => []) }, $queryRaw: vi.fn() }));
const jobs = vi.hoisted(() => vi.fn());
const watch = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("./moneyJobs.js", () => ({ getMoneyJobs: jobs }));
vi.mock("./observability.js", () => ({ watchRoutes: watch, getObservabilitySummary: () => ({ averageDurationMs: 210.4, errorRate: 0.01, requestsInWindow: 900 }) }));
vi.mock("./adminRecordReference.js", () => ({ adminRecordReferenceOrNull: (kind: string) => `${kind}_x` }));

import { getPlatformHealth, getProblems } from "./platformHealth.js";
import { partOfRoute, routeName } from "./routeNames.js";

type Row = { action: string; ago: number; route?: string; actorId?: number; extra?: object };
let rows: Row[] = [];
const PAY = "/api/public/nrms/payment-requests/:id";
const fail = (ago: number, extra: Partial<Row> & { extra?: object } = {}): Row => ({ action: "OBSERVABILITY_5XX_REQUEST", ago, route: PAY, ...extra, extra: { statusCode: 503, ...extra.extra } });
const good = (ago: number, route = PAY): Row => ({ action: "API_ROUTE_HEALTH", ago, route });
const crash = (ago: number, route: string, visitor: string): Row => ({ action: "CLIENT_ERROR", ago, route, extra: { message: "x is null", visitor, diagnostic: { fingerprint: "f1", frames: [] } } });

beforeEach(() => {
  getProblems.forget();
  watch.mockClear();
  jobs.mockResolvedValue([]);
  db.$queryRaw.mockResolvedValue([]);
  db.auditLog.findMany.mockImplementation(async ({ where, take }: any) => {
    const wanted: string[] = where.action.in ?? [where.action];
    return rows.filter((row) => wanted.includes(row.action)).sort((a, b) => a.ago - b.ago).slice(0, take).map((row) => ({
      action: row.action, actorId: row.actorId ?? null, actorRole: row.actorId ? "OWNER" : null, ip: "41.59.10.0", ua: "Chrome",
      actor: row.actorId ? { id: row.actorId, name: "Asha", fullName: null, role: "OWNER" } : null,
      createdAt: new Date(Date.now() - row.ago * 60_000), afterJson: { route: row.route, path: row.route, ...row.extra },
    }));
  });
});

describe("problems", () => {
  it("is one problem with three people, not three rows", async () => {
    rows = [fail(50, { extra: { visitor: "a" } }), fail(20, { extra: { visitor: "b" } }), fail(3, { actorId: 7 }), fail(2, { actorId: 7 })];
    const { problems, failing, people } = await getProblems();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ name: "Guest payment page", part: "payments", state: "active", times: 4, people: 3, visitors: 2, known: [{ name: "Asha", href: "/admin/owners/owner_x" }] });
    expect([failing, people]).toEqual([1, 3]);
    expect(Date.now() - Date.parse(problems[0].startedAt!)).toBeGreaterThan(49 * 60_000);
    expect(watch).toHaveBeenCalledWith([PAY]);
  });

  it("never shows a private link kept by an older version", async () => {
    rows = [fail(3, { route: "/api/public/nrms/payment-requests/tok3nValueAbC_xYz-1234" })];
    expect(JSON.stringify(await getProblems())).not.toContain("tok3n");
  });

  it("closes by itself once the address answers well, and starts a new story after a good pause", async () => {
    rows = [fail(50), good(10)];
    expect((await getProblems()).problems[0]).toMatchObject({ state: "closed", closedBy: null });
    getProblems.forget();
    rows = [fail(600), good(500), fail(5)];
    expect((await getProblems()).problems[0]).toMatchObject({ state: "active", times: 1 });
  });

  it("stays open, but quiet, without proof; and is forgotten after three days", async () => {
    rows = [fail(120)];
    expect((await getProblems()).problems[0].state).toBe("quiet");
    getProblems.forget();
    rows = [fail(3 * 1440 + 60)];
    expect((await getProblems()).problems[0]).toMatchObject({ state: "closed", closeNote: "Not met again for 3 days" });
  });

  it("shows an error from a developer's computer without counting it", async () => {
    const file = "http://localhost:3000/_next/static/chunks/a.js";
    rows = [{ ...crash(3, "/admin/sales", "a"), extra: { message: "x", visitor: "a", diagnostic: { fingerprint: "f9", frames: [], primaryFrame: { file } } } }, fail(4, { extra: { local: true } }), fail(200, { route: "/api/b" })];
    const { problems, failing, toCheck, people } = await getProblems();
    expect([failing, toCheck, people]).toEqual([0, 1, 1]);
    expect(problems.map((item) => item.local)).toEqual([false, true, true]);
    getProblems.forget();
    rows = [fail(4, { extra: { local: true } }), fail(3)];
    expect((await getProblems()).failing).toBe(1);
  });

  it("is reopened by a failure after an admin closed it", async () => {
    rows = [fail(50)];
    const { key } = (await getProblems()).problems[0];
    const closing: Row = { action: "IMPACT_MARK_RESTORED", ago: 40, actorId: 1, extra: { impactKey: `problem:${key}`, note: "Restarted" } };
    getProblems.forget();
    rows = [fail(50), closing];
    expect((await getProblems()).problems[0]).toMatchObject({ state: "closed", closedBy: "Asha", closeNote: "Restarted" });
    getProblems.forget();
    rows = [fail(50), closing, fail(2)];
    expect((await getProblems()).problems[0]).toMatchObject({ state: "active", times: 1 });
  });

  it("joins one crash met on two pages, and needs one of those people to open it well again", async () => {
    rows = [crash(30, "/public/properties/:id", "a"), crash(20, "/public/events", "b"), { action: "CLIENT_ROUTE_HEALTH", ago: 5, route: "/public/events", extra: { visitor: "c" } }];
    const [problem] = (await getProblems()).problems;
    expect(problem).toMatchObject({ kind: "browser", part: "website", people: 2, state: "quiet" });
    getProblems.forget();
    rows[2] = { ...rows[2], extra: { visitor: "b" } };
    expect((await getProblems()).problems[0].state).toBe("closed");
  });

  it("keeps an app crash apart from a page crash, with its version and phone", async () => {
    const extra = { app: "traveller", os: "Android 14", release: "0.1.3 (55)", message: "x is null", visitor: "p", diagnostic: { fingerprint: "f1", frames: [] } };
    rows = [crash(9, "/public/events", "a"), { action: "CLIENT_ERROR", ago: 3, route: "/app/traveller/booking-details", extra }];
    const { problems } = await getProblems();
    expect(problems).toHaveLength(2);
    expect(problems.find((item) => item.kind === "app")).toMatchObject({ part: "apps", name: "Traveller app, booking details", evidence: { device: "Android 14", release: "0.1.3 (55)" } });
  });

  it("puts a database that did not answer on the database, whatever the address", async () => {
    rows = [fail(3, { action: "SERVER_EXCEPTION", route: "/api/a", extra: { code: "P1001" } }), fail(2, { action: "SERVER_EXCEPTION", route: "/api/b", extra: { code: "P2024" } })];
    expect((await getProblems()).problems).toMatchObject([{ part: "database", name: "Database", times: 2 }]);
  });

  it("lists a stopped money job first class", async () => {
    rows = [];
    jobs.mockResolvedValue([{ key: "payout-batches", label: "Sending payout batches", state: "stopped", lastGoodAt: null, lastFailureAt: null, problem: null }]);
    expect(await getProblems()).toMatchObject({ failing: 1, toCheck: 0, people: 0, problems: [{ kind: "job", part: "payouts", state: "active" }] });
  });
});

describe("the last 24 hours", () => {
  it("counts each part in its own hour and names slow addresses", async () => {
    rows = [];
    db.$queryRaw.mockImplementation(async (parts: TemplateStringsArray) => parts.join("").includes("auditlog") ? [
      { action: "OBSERVABILITY_SLOW_REQUEST", route: "/api/public/properties/home-summary", ago: 0n, n: 4n, total: "8400.00" },
      { action: "SERVER_EXCEPTION", route: PAY, ago: 23, n: 2, total: null },
      { action: "CLIENT_ERROR", route: "/", ago: -1, n: 1, total: null },
    ] : []);
    const health = await getPlatformHealth();
    expect(health.hours!.payments[0]).toEqual({ errors: 2, slow: 0 });
    expect(health.hours!.website[23]).toEqual({ errors: 1, slow: 0 });
    expect(health.hours!.api[23]).toEqual({ errors: 0, slow: 4 });
    expect(health.slow).toEqual([{ route: "/api/public/properties/home-summary", name: "Home page stays", times: 4, averageMs: 2100 }]);
    expect(health.api.averageMs).toBe(210);
  });
});

describe("names", () => {
  it("says what an address is, or nothing", () => {
    expect(routeName("/api/public/properties/:id")).toBe("Opening a stay");
    expect(routeName("/api/public/properties")).toBe("Searching stays");
    expect(routeName("/admin/sales/visit-requests")).toBe("Admin, visit requests");
    expect(routeName("/admin/users/:id")).toBe("Admin, users");
    expect(routeName("/admin")).toBe("Admin");
    expect(routeName("/api/unknown")).toBeNull();
    expect(partOfRoute("/api/admin/disbursements/:id")).toBe("api");
    expect(partOfRoute("/api/admin/sales/leads")).toBe("api");
    expect(partOfRoute("/api/owner/payouts")).toBe("payouts");
    expect(partOfRoute("/api/sales/leads")).toBe("partners");
    expect(partOfRoute("/api/public/properties")).toBe("api");
  });
});
