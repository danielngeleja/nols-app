import { describe, it, expect } from "vitest";
import { Router, type RequestHandler } from "express";
import { markDoorGuard } from "./doorGuard.js";
import { createRecordingApp, walkMounts, authenticated, hasRole } from "./routeWalker.js";

const ok: RequestHandler = (_req, res) => void res.end();
const auth = markDoorGuard(((_req, _res, next) => next()) as RequestHandler, { authenticates: true, role: "ANY" });
const admin = markDoorGuard(((_req, _res, next) => next()) as RequestHandler, { authenticates: true, role: "ADMIN" });

function walk(register: (app: any) => void) {
  const rec = createRecordingApp();
  register(rec.app);
  const routes = walkMounts(rec.mounts, rec.direct);
  return (method: string, path: string) => routes.find((r) => r.method === method && r.path === path)!;
}

describe("route walker", () => {
  it("detects a router with no guard (the hole the manifest exists to catch)", () => {
    const r = Router();
    r.get("/secrets", ok);
    const find = walk((app) => app.use("/api/admin/x", r));
    expect(hasRole(find("GET", "/api/admin/x/secrets"), "ADMIN")).toBe(false);
  });

  it("applies path-less router.use guards to later routes only", () => {
    const r = Router();
    r.get("/before", ok);
    r.use(admin);
    r.get("/after", ok);
    const find = walk((app) => app.use("/api/admin/y", r));
    expect(hasRole(find("GET", "/api/admin/y/before"), "ADMIN")).toBe(false);
    expect(hasRole(find("GET", "/api/admin/y/after"), "ADMIN")).toBe(true);
  });

  it("applies path-scoped router.use guards only under their path", () => {
    const r = Router();
    r.use("/private", auth);
    r.get("/private/a", ok);
    r.get("/public/b", ok);
    const find = walk((app) => app.use("/api/z", r));
    expect(authenticated(find("GET", "/api/z/private/a"))).toBe(true);
    expect(authenticated(find("GET", "/api/z/public/b"))).toBe(false);
  });

  it("follows nested routers and route-level guards", () => {
    const inner = Router();
    inner.get("/open", ok);
    inner.post("/guarded", auth, ok);
    const outer = Router();
    outer.use("/inner", inner);
    const find = walk((app) => app.use("/api/n", outer));
    expect(authenticated(find("GET", "/api/n/inner/open"))).toBe(false);
    expect(authenticated(find("POST", "/api/n/inner/guarded"))).toBe(true);
  });

  it("carries app-level guards mounted on a path to later mounts under it", () => {
    const r = Router();
    r.get("/thing", ok);
    const find = walk((app) => {
      app.use("/api/owner", auth);
      app.use("/api/owner/things", r);
    });
    expect(authenticated(find("GET", "/api/owner/things/thing"))).toBe(true);
  });

  it("a role check without authentication is not enough", () => {
    const roleOnly = markDoorGuard(((_req, _res, next) => next()) as RequestHandler, { authenticates: false, role: "ADMIN" });
    const r = Router();
    r.get("/a", roleOnly, ok);
    const find = walk((app) => app.use("/api/admin/q", r));
    expect(hasRole(find("GET", "/api/admin/q/a"), "ADMIN")).toBe(false);
  });
});
