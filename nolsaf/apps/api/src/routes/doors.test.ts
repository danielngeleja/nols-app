import { beforeAll, describe, expect, it } from "vitest";
import { createRecordingApp, walkMounts, authenticated, hasRole, type WalkedRoute } from "../lib/security/routeWalker.js";
import { DOOR_PREFIXES, OPEN_ROUTES, doorFor } from "./doors.js";

// Walks the real registrars (docs/SECURITY_CENTRE_SPEC.md, A6). If this test
// fails, read routes/doors.ts before "fixing" the test.

let routes: WalkedRoute[] = [];
let mountPaths: string[] = [];

const key = (r: WalkedRoute) => `${r.method.replace(/^_/, "")} ${r.path}`;

beforeAll(async () => {
  const { registerApiRoutes, registerEarlyRoutes, registerRouteBodyParsers, registerFallbackHandlers } = await import("./index.js");
  const rec = createRecordingApp();
  registerEarlyRoutes(rec.app);
  registerRouteBodyParsers(rec.app);
  registerApiRoutes(rec.app);
  registerFallbackHandlers(rec.app);
  routes = walkMounts(rec.mounts, rec.direct);
  mountPaths = rec.mounts.map((m) => m.path);
}, 120_000);

describe("door manifest", () => {
  it("sees the whole API (walker sanity check)", () => {
    expect(routes.length).toBeGreaterThan(1500);
    expect(routes.some((r) => r.path === "/api/admin/goals" || r.path.startsWith("/api/admin/goals/"))).toBe(true);
  });

  it("every route belongs to a declared door", () => {
    const unclassified = routes.filter((r) => !doorFor(r.path)).map(key);
    expect(unclassified, "Add a prefix to DOOR_PREFIXES in routes/doors.ts").toEqual([]);
  });

  it("every admin route requires sign-in and the ADMIN role", () => {
    const open = routes
      .filter((r) => doorFor(r.path)?.door === "admin")
      .filter((r) => !hasRole(r, "ADMIN"))
      .map(key)
      .filter((k) => !OPEN_ROUTES[k]);
    expect(open, "Guard these with requireAuth + requireRole('ADMIN'), or list them in OPEN_ROUTES with a reason").toEqual([]);
  });

  it("every signed-in route requires authentication", () => {
    const open = routes
      .filter((r) => doorFor(r.path)?.door === "signed-in")
      .filter((r) => !authenticated(r))
      .map(key)
      .filter((k) => !OPEN_ROUTES[k]);
    expect(open, "Guard these with requireAuth / requireRole, or list them in OPEN_ROUTES with a reason").toEqual([]);
  });

  it("every webhook prefix and callback names how it is verified", () => {
    for (const p of DOOR_PREFIXES.filter((d) => d.door === "webhook")) expect(p.verifiedBy, p.prefix).toBeTruthy();
    for (const [k, v] of Object.entries(OPEN_ROUTES)) {
      expect(v.reason.length, k).toBeGreaterThan(8);
      if (v.kind === "callback") expect(v.verifiedBy, k).toBeTruthy();
    }
  });

  it("OPEN_ROUTES has no stale entries", () => {
    const live = new Set(routes.map(key));
    expect(Object.keys(OPEN_ROUTES).filter((k) => !live.has(k))).toEqual([]);
  });

  it("mounts no development, debug or test routes", () => {
    const suspicious = mountPaths.filter((p) => /(^|\/)(dev|debug|test|__\w+)(\/|$)/i.test(p));
    expect(suspicious).toEqual([]);
  });

  it("the set of open doors only changes on purpose (review the snapshot diff)", () => {
    // Every route reachable without signing in, by door. A change here is a
    // change to NoLSAF's attack surface: read the diff before updating it.
    const open = routes
      .filter((r) => !authenticated(r))
      .map((r) => `${doorFor(r.path)?.door ?? "?"} ${key(r)}`)
      .sort();
    expect([...new Set(open)]).toMatchSnapshot();
  });
});
