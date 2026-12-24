import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const h = vi.hoisted(() => ({ fake: null as any, db: null as any, notify: vi.fn(), mail: vi.fn() }));

vi.mock("@nolsaf/prisma", async () => {
  const { createFakeSecurityPrisma } = await import("../testing/fakeSecurityPrisma.js");
  h.db = createFakeSecurityPrisma();
  return { prisma: h.db.prisma };
});
vi.mock("../redis.js", async () => {
  const { createFakeSecurityRedis } = await import("../testing/fakeSecurityRedis.js");
  h.fake = createFakeSecurityRedis();
  return { getRedis: () => h.fake.redis };
});
vi.mock("../notifications.js", () => ({ notifyAdmins: (...a: unknown[]) => h.notify(...a) }));
vi.mock("../mailer.js", () => ({ sendMail: (...a: unknown[]) => h.mail(...a), SECURITY_EMAIL_FROM: "security@test" }));
vi.mock("../authorizationInvalidation.js", () => ({ revokeUserAuthorization: vi.fn(async () => {}) }));
vi.mock("../authSessionCache.js", () => ({ invalidateAuthSessionCacheForUser: vi.fn(async () => {}) }));
vi.mock("../../services/payouts/salesWithdrawal.js", () => {
  class SalesWithdrawalError extends Error {
    constructor(readonly code: string, message: string) {
      super(message);
    }
  }
  return {
    SalesWithdrawalError,
    placeSalesPayoutHold: async (partnerId: number, _adminId: number | null, reason: string) => {
      const p = h.db.salesPartners.find((x: any) => x.id === partnerId);
      if (p.payoutHoldAt) throw new SalesWithdrawalError("ALREADY_ON_HOLD", "already");
      Object.assign(p, { payoutHoldAt: new Date(), payoutHoldReason: reason });
    },
    clearSalesPayoutHold: async (partnerId: number) => {
      Object.assign(h.db.salesPartners.find((x: any) => x.id === partnerId), { payoutHoldAt: null, payoutHoldReason: null });
    },
  };
});

import { openIncident, __resetIncidentThrottle } from "./incidents.js";
import { invalidateRuleConfigCache } from "./rules.js";
import { __resetSignals } from "./signals.js";
import { __resetNetwork, ipBlock, smsPauseFor } from "./network.js";
import { beforeSmsCode, checkoutKind, onFailedSignIn, securityGate, looksLikeToken } from "./inline.js";
import { incidentTimeline } from "./incidentTimeline.js";
import { reloadTripwires, tripwireHash } from "./tripwires.js";
import { __resetSecurityStoreState } from "../securityStore.js";
import {
  ruleConfigDrift,
  ruleDormantPrivileged,
  ruleExportSpike,
  ruleImpersonation,
  ruleNewDestinationCashout,
  rulePrivilegedChange,
  rulePrivilegedSignIn,
  ruleSessionMoved,
  ruleStoreFallback,
  ruleTakeoverChain,
  type AuditRow,
  type RuleDb,
} from "./auditRules.js";
import { evaluateAuditRows } from "../../workers/securityRules.js";
import { checkDoorChanges, diffDoors } from "./doorChanges.js";
import { passwordSignInGate } from "./accountControls.js";
import crypto from "node:crypto";

const incidents = () => h.db.incidents as any[];
const byRule = (k: string) => incidents().filter((i) => i.ruleKey === k);
const setMode = (ruleKey: string, mode: string, thresholds: Record<string, number> | null = null) => {
  h.db.ruleConfigs.push({ ruleKey, mode, thresholds });
  invalidateRuleConfigCache();
};

beforeEach(async () => {
  for (const k of ["incidents", "ruleConfigs", "tripwires", "audits", "users", "sessions", "accountControls", "passkeys", "ownerPayoutControls", "salesPartners", "adminOtps", "bookings", "paymentEvents"]) h.db[k].length = 0;
  h.fake.store.clear();
  h.fake.state.down = false;
  h.notify.mockReset();
  h.mail.mockReset();
  invalidateRuleConfigCache();
  __resetSignals();
  __resetNetwork();
  __resetIncidentThrottle();
  __resetSecurityStoreState();
  await reloadTripwires();
});

describe("incidents", () => {
  it("keeps one open incident per rule and subject and counts only new events", async () => {
    const c = { ruleKey: "R7", subjectType: "admin", subjectKey: "user:1" };
    const a = await openIncident({ ...c, eventKeys: ["1"] });
    const b = await openIncident({ ...c, eventKeys: ["1", "2"] });
    await openIncident({ ...c, eventKeys: ["2"] });
    expect(a?.created).toBe(true);
    expect(b?.ref).toBe(a?.ref);
    expect(byRule("R7")).toHaveLength(1);
    expect(byRule("R7")[0].eventCount).toBe(2);
  });

  it("opens a new incident once the previous one is closed", async () => {
    const c = { ruleKey: "R7", subjectType: "admin", subjectKey: "user:1" };
    await openIncident({ ...c, eventKeys: ["1"] });
    Object.assign(incidents()[0], { status: "RESOLVED", openKey: null });
    await openIncident({ ...c, eventKeys: ["2"] });
    expect(byRule("R7")).toHaveLength(2);
  });

  it("does nothing for a rule that is OFF", async () => {
    setMode("R7", "OFF");
    expect(await openIncident({ ruleKey: "R7", subjectType: "admin", subjectKey: "user:1" })).toBeNull();
    expect(incidents()).toHaveLength(0);
  });

  it("alerts admins for P1 and P2, not P3, and emails P1 only when an address is set", async () => {
    process.env.SECURITY_ALERT_EMAIL = "sec@example.test";
    await openIncident({ ruleKey: "R7", subjectType: "admin", subjectKey: "user:1" }); // P3
    await openIncident({ ruleKey: "R9", subjectType: "provider", subjectKey: "/webhooks/x" }); // P1
    await vi.waitFor(() => expect(h.mail).toHaveBeenCalledTimes(1));
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify.mock.calls[0][0]).toBe("security_incident");
    // the email carries the reference only
    expect(String(h.mail.mock.calls[0][2])).not.toMatch(/webhooks/);
    delete process.env.SECURITY_ALERT_EMAIL;
  });

  it("never throws when the incident table is missing", async () => {
    const original = h.db.prisma.securityIncident.findUnique;
    h.db.prisma.securityIncident.findUnique = async () => {
      throw new Error("Table 'security_incident' doesn't exist");
    };
    await expect(openIncident({ ruleKey: "R7", subjectType: "admin", subjectKey: "user:1" })).resolves.toBeNull();
    h.db.prisma.securityIncident.findUnique = original;
  });
});

describe("inline rules", () => {
  it("R1 credential stuffing: one IP failing on 10 accounts; ENFORCE blocks it", async () => {
    for (let i = 0; i < 10; i++) onFailedSignIn(`victim${i}@example.test`, "203.0.113.9");
    await vi.waitFor(() => expect(byRule("R1")).toHaveLength(1));
    expect(byRule("R1")[0]).toMatchObject({ subjectType: "ip", subjectKey: "203.0.113.9", severity: "P2" });
    expect(ipBlock("203.0.113.9")).toBeNull(); // OBSERVE takes no action

    setMode("R1", "ENFORCE");
    __resetIncidentThrottle();
    for (let i = 0; i < 10; i++) onFailedSignIn(`other${i}@example.test`, "203.0.113.10");
    await vi.waitFor(() => expect(ipBlock("203.0.113.10")).not.toBeNull());
  });

  it("R2 account targeted: one account failing from 5 IPs, tied to the user", async () => {
    h.db.users.push({ id: 42, email: "owner@example.test", role: "OWNER" });
    for (let i = 1; i <= 5; i++) onFailedSignIn("Owner@Example.test", `198.51.100.${i}`);
    await vi.waitFor(() => expect(byRule("R2")).toHaveLength(1));
    expect(byRule("R2")[0]).toMatchObject({ subjectType: "user", subjectKey: "user:42" });
    expect(byRule("R2")[0].subjectLabel).not.toContain("owner@example.test");
    expect(h.db.accountControls).toHaveLength(0); // OBSERVE takes no action
  });

  it("R2 in ENFORCE requires a step-up for the targeted account, never for an admin", async () => {
    setMode("R2", "ENFORCE");
    h.db.users.push({ id: 42, email: "owner@example.test", role: "OWNER" }, { id: 1, email: "admin@example.test", role: "ADMIN" });
    for (let i = 1; i <= 5; i++) onFailedSignIn("owner@example.test", `198.51.100.${i}`);
    for (let i = 1; i <= 5; i++) onFailedSignIn("admin@example.test", `198.51.101.${i}`);
    await vi.waitFor(() => expect(byRule("R2")).toHaveLength(2));
    await vi.waitFor(() => expect(h.db.accountControls).toHaveLength(1));
    expect(h.db.accountControls[0]).toMatchObject({ userId: 42, stepUpSource: "rule:R2" });
    expect(h.db.accountControls[0].stepUpUntil.getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
    expect(byRule("R2").find((i) => i.subjectKey === "user:42")?.autoResponse).toMatchObject({ action: "step_up_required" });
  });

  it("R10 OTP pumping: foreign prefix paused in ENFORCE, home prefix never paused automatically", async () => {
    setMode("R10", "ENFORCE", { perForeignPrefix: 3, perHomePrefix: 3, perIp: 1000 });
    for (let i = 0; i < 3; i++) beforeSmsCode(`+23480000000${i}`, `192.0.2.${i}`);
    await vi.waitFor(() => expect(smsPauseFor("+2348000000099", "192.0.2.200")).not.toBeNull());
    expect(beforeSmsCode("+2348000000123", "192.0.2.201")).not.toBeNull();

    __resetIncidentThrottle();
    for (let i = 0; i < 3; i++) beforeSmsCode(`+25571000000${i}`, `192.0.2.${50 + i}`);
    await vi.waitFor(() => expect(byRule("R10").some((x) => x.subjectKey === "255")).toBe(true));
    expect(smsPauseFor("+255710000099", "192.0.2.99")).toBeNull();
  });

  it("R21 tripwire: a decoy sign-in identifier opens a P1 at once and counts the hit", async () => {
    h.db.tripwires.push({ id: 7, kind: "IDENTIFIER", valueHash: tripwireHash("IDENTIFIER", "decoy-admin@nolsaf.test"), label: "decoy admin", active: true, hitCount: 0 });
    await reloadTripwires();
    onFailedSignIn("DECOY-admin@nolsaf.test", "203.0.113.77");
    await vi.waitFor(() => expect(byRule("R21")).toHaveLength(1));
    expect(byRule("R21")[0].severity).toBe("P1");
    await vi.waitFor(() => expect(h.db.tripwires[0].hitCount).toBe(1));
    expect(h.notify).toHaveBeenCalledWith("security_incident", expect.objectContaining({ severity: "P1" }));
  });

  it("R21 cannot be switched off", async () => {
    setMode("R21", "OFF");
    h.db.tripwires.push({ id: 8, kind: "IDENTIFIER", valueHash: tripwireHash("IDENTIFIER", "decoy2@nolsaf.test"), label: "decoy", active: true, hitCount: 0 });
    await reloadTripwires();
    onFailedSignIn("decoy2@nolsaf.test", "203.0.113.78");
    await vi.waitFor(() => expect(byRule("R21")).toHaveLength(1));
  });
});

function gateApp() {
  const app = express();
  app.set("trust proxy", true);
  app.use(securityGate);
  app.use((req, _res, next) => {
    const uid = req.get("x-test-user");
    if (uid) (req as any).user = { id: Number(uid), role: "OWNER", ...(req.get("x-test-imp") ? { imp: true } : {}) };
    next();
  });
  app.get("/api/admin/secret", (_req, res) => res.sendStatus(403));
  app.post("/webhooks/azampay/owner", (_req, res) => res.sendStatus(401));
  app.get("/api/public/invoices/:token", (req, res) => res.sendStatus(req.params.token.startsWith("Good") ? 200 : 404));
  app.get("/api/anything", (_req, res) => res.sendStatus(200));
  app.post(["/api/public/bookings", "/api/payments/azampay/initiate"], (req, res) => res.sendStatus(req.get("x-test-refuse") ? 400 : 200));
  return app;
}

describe("request gate", () => {
  it("refuses a blocked IP before any route", async () => {
    const { blockIp } = await import("./network.js");
    await blockIp("203.0.113.50", 10, "test", "test");
    await request(gateApp()).get("/api/anything").set("X-Forwarded-For", "203.0.113.50").expect(403);
    await request(gateApp()).get("/api/anything").set("X-Forwarded-For", "203.0.113.51").expect(200);
  });

  it("R8 admin probing: 20 refusals for one signed-in user", async () => {
    const app = gateApp();
    for (let i = 0; i < 20; i++) await request(app).get("/api/admin/secret").set("x-test-user", "55");
    await vi.waitFor(() => expect(byRule("R8")).toHaveLength(1));
    expect(byRule("R8")[0].subjectKey).toBe("user:55");
  });

  it("R9 callback forgery: 3 rejected callbacks for one provider is a P1", async () => {
    const app = gateApp();
    for (let i = 0; i < 3; i++) await request(app).post("/webhooks/azampay/owner").set("X-Forwarded-For", `192.0.2.${i}`);
    await vi.waitFor(() => expect(byRule("R9")).toHaveLength(1));
    expect(byRule("R9")[0]).toMatchObject({ subjectKey: "/webhooks/azampay", severity: "P1" });
  });

  it("R9 keeps every sender, including new ones inside the quiet minute", async () => {
    const app = gateApp();
    for (let i = 1; i <= 6; i++) await request(app).post("/webhooks/azampay/owner").set("X-Forwarded-For", `192.0.2.${i}`);
    await vi.waitFor(() => expect([...byRule("R9")[0].evidence.ips].sort()).toEqual([1, 2, 3, 4, 5, 6].map((i) => `192.0.2.${i}`)));
    expect(byRule("R9")).toHaveLength(1);
  });

  describe("checkouts", () => {
    const pay = (app: express.Express, user: number | null, ip = "203.0.113.7") => {
      const r = request(app).post("/api/payments/azampay/initiate").set("X-Forwarded-For", ip);
      return user ? r.set("x-test-user", String(user)) : r;
    };
    const started = () => (h.db.audits as any[]).filter((a) => a.action === "CHECKOUT_STARTED");
    beforeEach(() => {
      h.db.users.push(
        { id: 116, email: "coralprobe.1@mailinator.com", phone: "+12021556312", role: "CUSTOMER", createdAt: new Date(Date.now() - 120_000) },
        { id: 7, email: "asha@example.test", phone: "+255712345678", role: "CUSTOMER", createdAt: new Date() },
      );
    });

    it("R24 opens an incident about an account that cannot be real, with its IP and no full contact", async () => {
      await request(gateApp()).post("/api/public/bookings").set("x-test-user", "116").set("X-Forwarded-For", "203.0.113.7").expect(200);
      await vi.waitFor(() => expect(byRule("R24")).toHaveLength(1));
      expect(byRule("R24")[0]).toMatchObject({ subjectType: "user", subjectKey: "user:116", severity: "P2", autoResponse: undefined });
      expect(byRule("R24")[0].evidence.ips).toEqual(["203.0.113.7"]);
      expect(JSON.stringify(byRule("R24")[0])).not.toMatch(/coralprobe|2021556312/);
      expect(started()[0]).toMatchObject({ actorId: 116, ip: "203.0.113.7", afterJson: { kind: "booking" } });
    });

    it("leaves an honest new guest alone, but still records the IP", async () => {
      await request(gateApp()).post("/api/public/bookings").set("x-test-user", "7").expect(200);
      await vi.waitFor(() => expect(started()).toHaveLength(1));
      await new Promise((r) => setTimeout(r, 30));
      expect(incidents()).toHaveLength(0);
    });

    it("ignores refused requests and support acting for a customer", async () => {
      const app = gateApp();
      await pay(app, 116).set("x-test-refuse", "1").expect(400);
      await pay(app, 116).set("x-test-imp", "1").expect(200);
      await new Promise((r) => setTimeout(r, 30));
      expect(started()).toHaveLength(0);
      expect(incidents()).toHaveLength(0);
    });

    it("R25 fires on repeated payments that never complete, not on a customer who paid", async () => {
      const app = gateApp();
      for (let i = 0; i < 7; i++) await pay(app, 7).expect(200);
      await vi.waitFor(() => expect(started()).toHaveLength(7));
      expect(byRule("R25")).toHaveLength(0);
      await pay(app, 7).expect(200);
      await vi.waitFor(() => expect(byRule("R25")).toHaveLength(1));
      expect(byRule("R25")[0].subjectKey).toBe("user:7");

      incidents().length = 0;
      __resetIncidentThrottle();
      const count = vi.spyOn(h.db.prisma.paymentEvent, "count").mockResolvedValue(1);
      await pay(app, 7).expect(200);
      await vi.waitFor(() => expect(count).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 30));
      expect(incidents()).toHaveLength(0);
      count.mockRestore();
    });

    it("R25 fires on one IP starting far too many payments", async () => {
      setMode("R25", "OBSERVE", { perIp: 3 });
      const app = gateApp();
      for (let i = 0; i < 3; i++) await pay(app, null).expect(200);
      await vi.waitFor(() => expect(byRule("R25")).toHaveLength(1));
      expect(byRule("R25")[0]).toMatchObject({ subjectType: "ip", subjectKey: "203.0.113.7" });
    });

    it("knows the checkout doors", () => {
      for (const p of ["azampay", "azampay/bank", "azampay/card", "coralcommerce/card", "coralcommerce/card/tenancy"]) expect(checkoutKind("POST", `/api/payments/${p}/initiate`)).toBe("payment");
      expect(checkoutKind("POST", "/api/customer/group-stays/gs_x/deposit/initiate-card")).toBe("payment");
      expect(checkoutKind("GET", "/api/public/bookings")).toBeNull();
      expect(checkoutKind("POST", "/api/payments/coralcommerce/card/callback")).toBeNull();
    });

    it("the timeline ties a callback incident to the account on the same IP, and to no other", async () => {
      const at = (m: number) => new Date(Date.UTC(2026, 11, 22, 14, m));
      h.db.users[0].createdAt = at(4);
      h.db.audits.push(
        { id: 1n, action: "USER_LOGIN", actorId: 116, ip: "203.0.113.7", afterJson: { success: true }, createdAt: at(5) },
        { id: 2n, action: "USER_LOGIN", actorId: 7, ip: "198.51.100.9", afterJson: { success: true }, createdAt: at(5) },
      );
      h.db.bookings.push({ id: 1, userId: 116, createdAt: at(6) });
      const callback = { subjectType: "provider", subjectKey: "coral", evidence: { summary: { lastIp: "192.0.2.1" }, ips: ["203.0.113.7"] }, firstSeenAt: at(0), lastSeenAt: at(23) };
      const timeline = await incidentTimeline(callback);
      expect(timeline?.matchedBy).toBe("ip");
      expect(timeline?.accounts.map((a) => a.id)).toEqual([116]);
      expect(timeline?.entries.map((e) => [e.title, e.sameIp])).toEqual([["Account created", false], ["Signed in", true], ["Started a booking", false]]);
      expect(JSON.stringify(timeline)).not.toContain("coralprobe");
      expect(await incidentTimeline({ ...callback, evidence: null })).toBeNull();
    });
  });

  it("R16 link guessing: 20 invalid tokens from one IP; ENFORCE blocks it", async () => {
    setMode("R16", "ENFORCE");
    const app = gateApp();
    for (let i = 0; i < 20; i++) await request(app).get(`/api/public/invoices/BadToken${i}AbCdEfGhIjKlMnOpQr`).set("X-Forwarded-For", "198.51.100.200");
    await vi.waitFor(() => expect(byRule("R16").some((x) => x.subjectType === "ip")).toBe(true));
    await vi.waitFor(() => expect(ipBlock("198.51.100.200")).not.toBeNull());
  });

  it("R16 shared link: one valid token opened from 5 IPs", async () => {
    const app = gateApp();
    for (let i = 1; i <= 5; i++) await request(app).get("/api/public/invoices/GoodTokenAbCdEfGhIjKlMnOpQrSt").set("X-Forwarded-For", `198.51.100.${i}`);
    await vi.waitFor(() => expect(byRule("R16").some((x) => x.subjectType === "link")).toBe(true));
  });

  it("R21 secret tripwire: a decoy API key in a header", async () => {
    h.db.tripwires.push({ id: 9, kind: "SECRET", valueHash: tripwireHash("SECRET", "sk_live_decoy_0123456789"), label: "decoy key", active: true, hitCount: 0 });
    await reloadTripwires();
    await request(gateApp()).get("/api/anything").set("Authorization", "Bearer sk_live_decoy_0123456789").expect(200);
    await vi.waitFor(() => expect(byRule("R21")).toHaveLength(1));
  });

  it("treats slugs as slugs and signed values as tokens", () => {
    expect(looksLikeToken("beautiful-beach-house-in-zanzibar-town")).toBe(false);
    expect(looksLikeToken("bk_3kQ9xYwZ0aBcDeFgHiJk")).toBe(true);
    expect(looksLikeToken("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc")).toBe(true);
  });
});

// ---------------------------------------------------------------- audit rules

let auditId = 1;
const row = (action: string, extra: Partial<AuditRow> = {}): AuditRow => ({
  id: auditId++,
  actorId: null,
  actorRole: null,
  action,
  entity: "SYSTEM",
  entityId: null,
  ip: "192.0.2.1",
  ua: "UA",
  afterJson: {},
  createdAt: new Date("2026-12-10T10:00:00Z"),
  ...extra,
});

function fakeDb(rows: AuditRow[], watched: number[] = [1]): RuleDb {
  const forUser = (uid: number) => (r: AuditRow) => r.entity === `user:${uid}` || r.actorId === uid;
  const inRange = (since: Date, until: Date) => (r: AuditRow) => r.createdAt >= since && r.createdAt < until;
  return {
    async rowsForUser(uid, actions, since, until) {
      return rows.filter((r) => actions.includes(r.action) && forUser(uid)(r) && inRange(since, until)(r));
    },
    async rowsByActor(aid, actions, since, until) {
      return rows.filter((r) => actions.includes(r.action) && r.actorId === aid && inRange(since, until)(r));
    },
    async watchedAdminIds() {
      return watched;
    },
    async lastSignIns(ids) {
      const m = new Map<number, Date | null>();
      for (const id of ids) {
        const s = rows.filter((r) => r.action === "USER_LOGIN" && r.actorId === id).pop();
        m.set(id, s?.createdAt ?? null);
      }
      return m;
    },
    async recentlyClosed() {
      return false;
    },
  };
}

const T = (k: string) => (import("./rules.js").then((m) => m.RULES[k].defaults));

describe("audit rules", () => {
  it("R3 takeover chain: password reset then a new payout destination within 72h", async () => {
    const reset = row("ACCOUNT_PASSWORD_RESET", { entity: "user:9", createdAt: new Date("2026-12-10T08:00:00Z") });
    const dest = row("USER_PAYOUT_DESTINATION_VERIFIED", { entity: "user:9", actorId: 9, actorRole: "OWNER", createdAt: new Date("2026-12-11T08:00:00Z") });
    const out = await ruleTakeoverChain([dest], fakeDb([reset, dest]), await T("R3"));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ ruleKey: "R3", subjectKey: "user:9" });
    const old = row("ACCOUNT_PASSWORD_RESET", { entity: "user:9", createdAt: new Date("2026-12-01T08:00:00Z") });
    expect(await ruleTakeoverChain([dest], fakeDb([old, dest]), await T("R3"))).toHaveLength(0);
  });

  it("R4 new destination cash-out: automatic withdrawal hours after the destination changed", async () => {
    const dest = row("USER_PAYOUT_DESTINATION_VERIFIED", { entity: "user:9", createdAt: new Date("2026-12-10T08:00:00Z") });
    const auto = row("OWNER_PAYOUT_WITHDRAWAL_CONFIRMED", { actorId: 9, actorRole: "OWNER", entity: "PayoutRelease", afterJson: { lane: "AUTO", payable: 900000 }, createdAt: new Date("2026-12-10T12:00:00Z") });
    const manual = row("OWNER_PAYOUT_WITHDRAWAL_CONFIRMED", { actorId: 9, actorRole: "OWNER", entity: "PayoutRelease", afterJson: { lane: "MANUAL" }, createdAt: new Date("2026-12-10T12:00:00Z") });
    expect(await ruleNewDestinationCashout([auto], fakeDb([dest, auto]), await T("R4"))).toHaveLength(1);
    expect(await ruleNewDestinationCashout([manual], fakeDb([dest, manual]), await T("R4"))).toHaveLength(0);
  });

  it("R5 privileged sign-in: night in EAT, or new IP and new device", async () => {
    const history = row("USER_LOGIN", { actorId: 1, actorRole: "ADMIN", ip: "10.0.0.1", ua: "Mac", createdAt: new Date("2026-12-09T09:00:00Z") });
    const night = row("USER_LOGIN", { actorId: 1, actorRole: "ADMIN", ip: "10.0.0.1", ua: "Mac", createdAt: new Date("2026-12-10T22:30:00Z") }); // 01:30 EAT
    const stranger = row("USER_LOGIN", { actorId: 1, actorRole: "ADMIN", ip: "203.0.113.5", ua: "Linux", createdAt: new Date("2026-12-10T10:00:00Z") });
    const normal = row("USER_LOGIN", { actorId: 1, actorRole: "ADMIN", ip: "10.0.0.1", ua: "Mac", createdAt: new Date("2026-12-10T10:00:00Z") });
    const db = fakeDb([history, night, stranger, normal]);
    const out = await rulePrivilegedSignIn([night, stranger, normal], db, await T("R5"));
    expect(out.map((c) => (c.summary as any).reasons[0])).toEqual(["signed in at 01:00 EAT", "new IP and new device"]);
  });

  it("R6 privileged change: passkey removed from a watched admin; promotions always", async () => {
    const removed = row("ADMIN_PASSKEY_REMOVED", { actorId: 1, actorRole: "ADMIN", entity: "user:1" });
    const promoted = row("ADMIN_USER_PROMOTED_TO_ADMIN", { actorId: 1, actorRole: "ADMIN", entity: "user:77" });
    const customerPw = row("USER_PASSWORD_CHANGE", { actorId: 50, actorRole: "CUSTOMER", entity: "user:50" });
    const out = await rulePrivilegedChange([removed, promoted, customerPw], fakeDb([], [1]));
    expect(out.map((c) => c.subjectKey)).toEqual(["user:1", "user:77"]);
  });

  it("R7 impersonation: every start is recorded", () => {
    const out = ruleImpersonation([row("IMPERSONATE_ISSUE", { actorId: 1, entity: "user:9" }), row("USER_LOGIN")]);
    expect(out).toHaveLength(1);
    expect(out[0].ruleKey).toBe("R7");
  });

  it("R22 session moved: one incident per SESSION_MOVED row", () => {
    const moved = row("SESSION_MOVED", {
      actorId: 1, actorRole: "ADMIN", entity: "session:abc",
      ip: "203.0.113.5", ua: "curl/8.0 attacker-box",
      afterJson: { fromIpPrefix: "154.74.192", toIpPrefix: "203.0.113", deviceChanged: true },
    });
    const out = ruleSessionMoved([moved, row("USER_LOGIN")]);
    expect(out).toHaveLength(1);
    expect(out[0].ruleKey).toBe("R22");
    expect(out[0].subjectKey).toBe("session:abc");
    expect((out[0].summary as any).fromNetwork).toBe("154.74.192");
  });

  it("R11 export spike: 20 exports by one admin in an hour", async () => {
    const now = new Date("2026-12-10T10:30:00Z");
    const rows = Array.from({ length: 20 }, (_, i) => row(i % 2 ? "REPORT_PRINT" : "PAYMENTS_CSV_EXPORT", { actorId: 3, createdAt: new Date(now.getTime() - i * 60_000) }));
    const out = await ruleExportSpike(rows.slice(0, 1), fakeDb(rows), await T("R11"), now);
    expect(out).toHaveLength(1);
    expect((out[0].summary as any).exports).toBe(20);
    expect(await ruleExportSpike(rows.slice(0, 1), fakeDb(rows.slice(0, 19)), await T("R11"), now)).toHaveLength(0);
  });

  it("R12 store fallback: one incident per instance", () => {
    const out = ruleStoreFallback([row("SECURITY_STORE_FALLBACK", { afterJson: { instance: "ip-10-0-0-5:42", area: "admin-otp" } })]);
    expect(out[0]).toMatchObject({ ruleKey: "R12", subjectKey: "ip-10-0-0-5:42" });
  });

  it("R13 config drift: only after the drift lasts 5 minutes", async () => {
    const fleet = { drift: true, instances: [{ instance: "a", controlsHash: "1111" }, { instance: "b", controlsHash: "2222" }] };
    const t = await T("R13");
    expect(ruleConfigDrift(fleet, Date.now() - 60_000, t)).toBeNull();
    expect(ruleConfigDrift(fleet, Date.now() - 6 * 60_000, t)?.ruleKey).toBe("R13");
    expect(ruleConfigDrift({ ...fleet, drift: false }, Date.now() - 6 * 60_000, t)).toBeNull();
  });

  it("R15 dormant privileged account: no sign-in for 45 days", async () => {
    const recent = row("USER_LOGIN", { actorId: 1, createdAt: new Date("2026-12-01T10:00:00Z") });
    const old = row("USER_LOGIN", { actorId: 2, createdAt: new Date("2026-09-01T10:00:00Z") });
    const out = await ruleDormantPrivileged(fakeDb([recent, old], [1, 2, 3]), await T("R15"), new Date("2026-12-10T10:00:00Z"));
    expect(out.map((c) => c.subjectKey)).toEqual(["user:2", "user:3"]);
  });

  it("the worker turns fixture rows into incidents and does not double count a replay", async () => {
    const reset = row("ACCOUNT_PASSWORD_RESET", { entity: "user:9", createdAt: new Date("2026-12-10T08:00:00Z") });
    const dest = row("USER_PAYOUT_DESTINATION_VERIFIED", { entity: "user:9", createdAt: new Date("2026-12-10T09:00:00Z") });
    const imp = row("IMPERSONATE_ISSUE", { actorId: 1, entity: "user:9" });
    const db = fakeDb([reset, dest, imp]);
    await evaluateAuditRows([dest, imp], db);
    await evaluateAuditRows([dest, imp], db);
    expect(byRule("R3")).toHaveLength(1);
    expect(byRule("R3")[0].eventCount).toBe(1);
    expect(byRule("R7")).toHaveLength(1);
    expect(h.db.ownerPayoutControls).toHaveLength(0); // OBSERVE holds nothing
  });

  it("R3 in ENFORCE holds the owner's payouts and the sales withdrawals, recorded as a rule", async () => {
    setMode("R3", "ENFORCE");
    h.db.users.push({ id: 9, role: "OWNER" });
    h.db.salesPartners.push({ id: 70, userId: 9, payoutHoldAt: null });
    const reset = row("ACCOUNT_PASSWORD_RESET", { entity: "user:9", createdAt: new Date("2026-12-10T08:00:00Z") });
    const dest = row("USER_PAYOUT_DESTINATION_VERIFIED", { entity: "user:9", createdAt: new Date("2026-12-10T09:00:00Z") });
    await evaluateAuditRows([dest], fakeDb([reset, dest]));
    expect(h.db.ownerPayoutControls[0]).toMatchObject({ ownerId: 9, holdById: null });
    expect(h.db.ownerPayoutControls[0].holdAt).toBeInstanceOf(Date);
    expect(h.db.salesPartners[0].payoutHoldAt).toBeInstanceOf(Date);
    expect(h.db.audits.find((a: any) => a.action === "OWNER_PAYOUT_HOLD_PLACED")).toMatchObject({ actorId: null, actorRole: "SYSTEM" });
    expect(byRule("R3")[0].autoResponse).toMatchObject({ action: "payouts_held", owner: "held", sales: "held" });
  });

  it("R4 in ENFORCE takes the owner out of the automatic lane with a hold", async () => {
    setMode("R4", "ENFORCE");
    h.db.users.push({ id: 9, role: "OWNER" });
    const dest = row("USER_PAYOUT_DESTINATION_VERIFIED", { entity: "user:9", createdAt: new Date("2026-12-10T08:00:00Z") });
    const auto = row("OWNER_PAYOUT_WITHDRAWAL_CONFIRMED", { actorId: 9, actorRole: "OWNER", entity: "PayoutRelease", afterJson: { lane: "AUTO" }, createdAt: new Date("2026-12-10T12:00:00Z") });
    await evaluateAuditRows([auto], fakeDb([dest, auto]));
    expect(h.db.ownerPayoutControls[0]).toMatchObject({ ownerId: 9 });
    expect(byRule("R4")[0].autoResponse).toMatchObject({ action: "payouts_held", owner: "held", sales: "none" });
  });
});

describe("password sign-in gate", () => {
  const owner = { id: 9, role: "OWNER", passwordHash: "argon-old" };
  const fingerprint = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

  it("refuses a password sign-in while the forced reset is pending, and lifts itself once the password changes", async () => {
    h.db.accountControls.push({ userId: 9, forceResetAt: new Date(), forceResetFrom: fingerprint("argon-old") });
    expect((await passwordSignInGate(owner))?.body.code).toBe("PASSWORD_RESET_REQUIRED");
    expect(await passwordSignInGate({ ...owner, passwordHash: "argon-new" })).toBeNull();
    expect(h.db.accountControls[0].forceResetAt).toBeNull();
  });

  it("refuses a password alone during a step-up, and stops when it expires", async () => {
    h.db.accountControls.push({ userId: 9, stepUpUntil: new Date(Date.now() + 60_000) });
    expect((await passwordSignInGate(owner))?.body.code).toBe("STEP_UP_REQUIRED");
    h.db.accountControls[0].stepUpUntil = new Date(Date.now() - 1000);
    expect(await passwordSignInGate(owner)).toBeNull();
  });

  it("never gates admins (they always need a passkey or authenticator after the password)", async () => {
    h.db.accountControls.push({ userId: 1, stepUpUntil: new Date(Date.now() + 60_000) });
    expect(await passwordSignInGate({ id: 1, role: "ADMIN", passwordHash: "x" })).toBeNull();
  });

  it("lets sign-in through when the controls table is not there yet", async () => {
    const model = h.db.prisma.securityAccountControl;
    h.db.prisma.securityAccountControl = { findUnique: async () => { throw Object.assign(new Error("Table does not exist"), { code: "P2021" }); } };
    expect(await passwordSignInGate(owner)).toBeNull();
    h.db.prisma.securityAccountControl = model;
  });
});

describe("R17 release door change", () => {
  it("diffs open doors", () => {
    expect(diffDoors(["GET /a", "GET /b"], ["GET /b", "POST /c"])).toEqual({ added: ["POST /c"], removed: ["GET /a"] });
  });

  it("records the first build, then opens an incident when a new open route appears", async () => {
    const build = (extra: boolean) => {
      const app = express();
      app.get("/api/public/a", (_req, res) => res.end());
      if (extra) app.post("/api/public/new-door", (_req, res) => res.end());
      return app;
    };
    await checkDoorChanges(build(false));
    expect(byRule("R17")).toHaveLength(0);
    await checkDoorChanges(build(true));
    expect(byRule("R17")).toHaveLength(1);
    expect((byRule("R17")[0].evidence.summary as any).added).toEqual(["POST /api/public/new-door"]);
  });
});
