import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

const h = vi.hoisted(() => ({
  fake: null as any,
  db: null as any,
  revoke: vi.fn(async () => {}),
  clear: vi.fn(async () => {}),
  recovery: vi.fn(async (_req: unknown, _id: number) => true),
  grant: { on: true },
}));

vi.mock("@nolsaf/prisma", async () => {
  const { createFakeSecurityPrisma } = await import("../lib/testing/fakeSecurityPrisma.js");
  h.db = createFakeSecurityPrisma();
  return { prisma: h.db.prisma };
});
vi.mock("../lib/redis.js", async () => {
  const { createFakeSecurityRedis } = await import("../lib/testing/fakeSecurityRedis.js");
  h.fake = createFakeSecurityRedis();
  return { getRedis: () => h.fake.redis };
});
vi.mock("../lib/authorizationInvalidation.js", () => ({ revokeUserAuthorization: (...a: any[]) => (h.revoke as any)(...a) }));
vi.mock("../lib/authSessionCache.js", () => ({ invalidateAuthSessionCacheForUser: vi.fn(async () => {}) }));
vi.mock("../lib/loginAttemptTracker.js", () => ({ clearFailedAttempts: (...a: any[]) => (h.clear as any)(...a) }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: vi.fn() }));
vi.mock("../lib/sms.js", () => ({ sendSms: vi.fn(async () => ({ success: true })) }));
vi.mock("../lib/mailer.js", () => ({ sendMail: vi.fn(async () => ({ success: true })), SECURITY_EMAIL_FROM: "security@example.test" }));
vi.mock("../lib/privilegedRecovery.js", () => ({ approveRecovery: (req: unknown, id: number) => h.recovery(req, id) }));
vi.mock("../lib/financeGrantStore.js", () => ({ hasFinanceGrant: async () => h.grant.on }));
vi.mock("../services/payouts/salesWithdrawal.js", () => {
  class SalesWithdrawalError extends Error {
    constructor(readonly code: string, message: string) {
      super(message);
    }
  }
  return {
    SalesWithdrawalError,
    placeSalesPayoutHold: async () => {},
    clearSalesPayoutHold: async () => {},
  };
});

import securityRouter, { canActSecurity, canReadSecurity } from "./admin.security.js";
import { __resetNetwork, ipBlock, smsPauseFor } from "../lib/security/network.js";
import { invalidateRuleConfigCache } from "../lib/security/rules.js";

type Claims = { id: number; role?: string; adminMethod?: string; authenticatedAt?: number; imp?: boolean };
const nowSec = () => Math.floor(Date.now() / 1000);
const fresh = (id = 1): Claims => ({ id, role: "ADMIN", adminMethod: "passkey", authenticatedAt: nowSec() - 30 });
const stale = (id = 1): Claims => ({ id, role: "ADMIN", adminMethod: "passkey", authenticatedAt: nowSec() - 600 });

function app(claims: Claims) {
  const a = express();
  a.set("trust proxy", true);
  a.use(express.json());
  a.use((req, _res, next) => {
    (req as any).user = claims;
    next();
  });
  a.use("/api/admin/security", securityRouter);
  return a;
}

const audits = (action: string) => (h.db.audits as any[]).filter((r) => r.action === action);

beforeEach(() => {
  for (const k of ["incidents", "ruleConfigs", "tripwires", "audits", "users", "sessions", "accountControls", "passkeys", "adminAudits", "ownerPayoutControls", "salesPartners", "adminOtps"]) h.db[k].length = 0;
  h.fake.store.clear();
  h.revoke.mockClear();
  h.clear.mockClear();
  h.recovery.mockClear();
  h.grant.on = true;
  // 10: owner with a pending forced reset and an active step-up; 11: owner on hold; 2: another privileged admin.
  h.db.users.push(
    { id: 10, email: "held@example.test", role: "OWNER", name: "Reset", passwordHash: "argon-10" },
    { id: 11, email: "hold@example.test", role: "OWNER", name: "Held" },
    { id: 2, email: "second@example.test", role: "ADMIN", name: "Second admin" },
  );
  h.db.accountControls.push({ userId: 10, forceResetAt: new Date(), forceResetFrom: "f".repeat(64), stepUpUntil: new Date(Date.now() + 3_600_000) });
  h.db.ownerPayoutControls.push({ ownerId: 11, holdAt: new Date(), holdReason: "earlier", holdById: 1 });
  h.db.passkeys.push({ id: 1, userId: 9 }, { id: 2, userId: 9 });
  __resetNetwork();
  invalidateRuleConfigCache();
  delete process.env.PRIVILEGED_ADMIN_IDS;
  h.db.users.push({ id: 9, email: "owner@example.test", phone: "+255700000009", role: "OWNER", name: "Owner", passwordHash: "argon-9", twoFactorEnabled: true, totpSecretEnc: "enc" });
  h.db.sessions.push({ id: "11111111-1111-4111-8111-111111111111", userId: 9, revokedAt: null, createdAt: new Date(), lastSeenAt: new Date() });
  h.db.incidents.push({ id: 1, ref: "si_testincident01", ruleKey: "R2", severity: "P2", subjectType: "user", subjectKey: "user:9", subjectLabel: "ow***", status: "OPEN", openKey: "R2:user:user:9", firstSeenAt: new Date(), lastSeenAt: new Date(), eventCount: 5, evidence: { auditIds: [], summary: { distinctIps: 5 } } });
  h.db.tripwires.push({ id: 3, kind: "IDENTIFIER", valueHash: "x".repeat(64), label: "decoy", active: true, hitCount: 0, createdAt: new Date() });
});

afterEach(() => {
  delete process.env.PRIVILEGED_ADMIN_IDS;
});

const reason = "Investigating incident si_testincident01";

/** Every action: path, body, the audit action it must write, and how to tell it ran. */
const ACTIONS: Array<{ name: string; method: "post" | "put"; path: string; body: any; audit: string; ran: () => boolean }> = [
  { name: "acknowledge incident", method: "post", path: "/incidents/si_testincident01/acknowledge", body: { note: reason }, audit: "SECURITY_INCIDENT_ACKNOWLEDGED", ran: () => h.db.incidents[0].status === "ACKNOWLEDGED" },
  { name: "resolve incident", method: "post", path: "/incidents/si_testincident01/resolve", body: { resolution: "FALSE_POSITIVE", note: reason }, audit: "SECURITY_INCIDENT_RESOLVED", ran: () => h.db.incidents[0].status === "FALSE_POSITIVE" && h.db.incidents[0].openKey === null },
  { name: "unlock account", method: "post", path: "/accounts/unlock", body: { userId: 9, reason }, audit: "SECURITY_ACCOUNT_UNLOCKED", ran: () => h.clear.mock.calls.length === 2 },
  { name: "revoke all sessions", method: "post", path: "/sessions/revoke-all", body: { userId: 9, reason }, audit: "SECURITY_SESSIONS_REVOKED", ran: () => h.revoke.mock.calls.length === 1 },
  { name: "revoke one session", method: "post", path: "/sessions/revoke", body: { sessionId: "11111111-1111-4111-8111-111111111111", reason }, audit: "SECURITY_SESSION_REVOKED", ran: () => h.db.sessions[0].revokedAt instanceof Date },
  { name: "block IP", method: "post", path: "/network/block", body: { target: "203.0.113.66", minutes: 60, reason }, audit: "SECURITY_IP_BLOCKED", ran: () => ipBlock("203.0.113.66") !== null },
  { name: "unblock IP", method: "post", path: "/network/unblock", body: { target: "203.0.113.67", reason }, audit: "SECURITY_IP_UNBLOCKED", ran: () => true },
  { name: "pause SMS codes", method: "post", path: "/network/sms-pause", body: { target: "234", minutes: 60, reason }, audit: "SECURITY_SMS_PAUSED", ran: () => smsPauseFor("+2348012345678", "") !== null },
  { name: "resume SMS codes", method: "post", path: "/network/sms-resume", body: { target: "234", reason }, audit: "SECURITY_SMS_RESUMED", ran: () => true },
  { name: "change a rule", method: "put", path: "/rules/R1", body: { mode: "ENFORCE", thresholds: { accounts: 15 }, reason }, audit: "SECURITY_RULE_CHANGED", ran: () => h.db.ruleConfigs.some((r: any) => r.ruleKey === "R1" && r.mode === "ENFORCE") },
  { name: "arm a tripwire", method: "post", path: "/tripwires", body: { kind: "SECRET", value: "sk_live_decoy_abcdef123456", label: "Decoy key in old backup", reason }, audit: "SECURITY_TRIPWIRE_ADDED", ran: () => h.db.tripwires.length === 2 },
  { name: "disable a tripwire", method: "post", path: "/tripwires/disable", body: { id: 3, reason }, audit: "SECURITY_TRIPWIRE_DISABLED", ran: () => h.db.tripwires[0].active === false },
  // S3
  { name: "force a password reset", method: "post", path: "/accounts/force-reset", body: { userId: 9, reason }, audit: "SECURITY_PASSWORD_RESET_FORCED", ran: () => h.db.accountControls.some((c: any) => c.userId === 9 && c.forceResetAt instanceof Date && c.forceResetFrom?.length === 64) && h.revoke.mock.calls.length === 1 },
  { name: "cancel a forced reset", method: "post", path: "/accounts/cancel-reset", body: { userId: 10, reason }, audit: "SECURITY_PASSWORD_RESET_CANCELLED", ran: () => h.db.accountControls.find((c: any) => c.userId === 10).forceResetAt === null },
  { name: "clear a step-up", method: "post", path: "/accounts/step-up/clear", body: { userId: 10, reason }, audit: "SECURITY_STEP_UP_CLEARED", ran: () => h.db.accountControls.find((c: any) => c.userId === 10).stepUpUntil === null },
  { name: "reset second factors", method: "post", path: "/accounts/reset-mfa", body: { userId: 9, reason, checks: ["ID_CHECK"] }, audit: "SECURITY_MFA_RESET", ran: () => {
    const u = h.db.users.find((x: any) => x.id === 9);
    return h.db.passkeys.length === 0 && u.totpSecretEnc === null && u.twoFactorEnabled === false && h.revoke.mock.calls.length === 1;
  } },
  { name: "hold payouts", method: "post", path: "/payouts/hold", body: { userId: 9, reason }, audit: "SECURITY_PAYOUTS_HELD", ran: () => h.db.ownerPayoutControls.some((c: any) => c.ownerId === 9 && c.holdAt instanceof Date) },
  { name: "release payouts", method: "post", path: "/payouts/release", body: { userId: 11, reason }, audit: "SECURITY_PAYOUTS_RELEASED", ran: () => h.db.ownerPayoutControls.find((c: any) => c.ownerId === 11).holdAt === null },
  { name: "approve an admin recovery", method: "post", path: "/privileged/recovery", body: { userId: 2, identityVerified: true, reason }, audit: "SECURITY_RECOVERY_APPROVAL", ran: () => h.recovery.mock.calls.length === 1 && h.recovery.mock.calls[0][1] === 2 },
];

describe("Security Centre actions", () => {
  for (const a of ACTIONS) {
    describe(a.name, () => {
      it("is refused without a fresh passkey sign-in, and changes nothing", async () => {
        await request(app(stale()))[a.method](`/api/admin/security${a.path}`).send(a.body).expect(403);
        expect(audits(a.audit)).toHaveLength(0);
      });

      it("is refused for an admin outside PRIVILEGED_ADMIN_IDS", async () => {
        process.env.PRIVILEGED_ADMIN_IDS = "1,2";
        await request(app(fresh(3)))[a.method](`/api/admin/security${a.path}`).send(a.body).expect(403);
        expect(audits(a.audit)).toHaveLength(0);
      });

      it("runs for a privileged admin with a fresh passkey and writes its audit row", async () => {
        process.env.PRIVILEGED_ADMIN_IDS = "1,2";
        const res = await request(app(fresh(1)))[a.method](`/api/admin/security${a.path}`).send(a.body);
        expect(res.status, JSON.stringify(res.body)).toBe(200);
        expect(audits(a.audit)).toHaveLength(1);
        expect(audits(a.audit)[0]).toMatchObject({ actorId: 1 });
        expect(a.ran()).toBe(true);
      });
    });
  }

  it("needs a reason for every action", async () => {
    await request(app(fresh())).post("/api/admin/security/network/block").send({ target: "203.0.113.66", minutes: 60 }).expect(400);
    expect(ipBlock("203.0.113.66")).toBeNull();
  });

  it("does not run the action when its audit row cannot be written", async () => {
    const create = h.db.prisma.auditLog.create;
    h.db.prisma.auditLog.create = async () => {
      throw new Error("audit down");
    };
    const res = await request(app(fresh())).post("/api/admin/security/network/block").send({ target: "203.0.113.68", minutes: 60, reason });
    h.db.prisma.auditLog.create = create;
    expect(res.status).toBe(500);
    expect(ipBlock("203.0.113.68")).toBeNull();
  });

  it("refuses to block the admin's own connection", async () => {
    await request(app(fresh())).post("/api/admin/security/network/block").set("X-Forwarded-For", "198.51.100.7").send({ target: "198.51.100.0/24", minutes: 60, reason }).expect(400);
  });

  it("refuses ENFORCE for a rule with no automatic response, and OFF for tripwires", async () => {
    await request(app(fresh())).put("/api/admin/security/rules/R5").send({ mode: "ENFORCE", reason }).expect(400);
    await request(app(fresh())).put("/api/admin/security/rules/R21").send({ mode: "OFF", reason }).expect(400);
  });

  it("needs the finance code to release a payout hold, and changes nothing without it", async () => {
    h.grant.on = false;
    const res = await request(app(fresh())).post("/api/admin/security/payouts/release").send({ userId: 11, reason }).expect(403);
    expect(res.body.error).toBe("finance_grant_required");
    expect(audits("SECURITY_PAYOUTS_RELEASED")).toHaveLength(0);
    expect(h.db.ownerPayoutControls[0].holdAt).toBeInstanceOf(Date);
  });

  it("sends admin password and passkey changes to approved recovery, and refuses the acting admin's own account", async () => {
    await request(app(fresh())).post("/api/admin/security/accounts/force-reset").send({ userId: 2, reason }).expect(400);
    await request(app(fresh())).post("/api/admin/security/accounts/reset-mfa").send({ userId: 2, reason, checks: ["ID_CHECK"] }).expect(400);
    await request(app(fresh(9 as any))).post("/api/admin/security/payouts/hold").send({ userId: 9, reason }).expect(400);
    expect(audits("SECURITY_PASSWORD_RESET_FORCED")).toHaveLength(0);
    expect(audits("SECURITY_MFA_RESET")).toHaveLength(0);
  });

  it("refuses an admin recovery without confirmed identity, and reports a refused approval", async () => {
    process.env.PRIVILEGED_ADMIN_IDS = "1,2";
    await request(app(fresh(1))).post("/api/admin/security/privileged/recovery").send({ userId: 2, reason }).expect(400);
    expect(h.recovery).not.toHaveBeenCalled();
    h.recovery.mockResolvedValueOnce(false);
    await request(app(fresh(1))).post("/api/admin/security/privileged/recovery").send({ userId: 2, identityVerified: true, reason }).expect(403);
  });

  it("holds only accounts that have payouts", async () => {
    await request(app(fresh())).post("/api/admin/security/payouts/hold").send({ userId: 2, reason }).expect(400);
    expect(audits("SECURITY_PAYOUTS_HELD")).toHaveLength(0);
  });

  it("never stores or returns a tripwire's value", async () => {
    const res = await request(app(fresh())).post("/api/admin/security/tripwires").send({ kind: "LINK", value: "DecoyLinkToken0123456789abc", label: "Decoy invoice link", reason }).expect(200);
    expect(JSON.stringify(res.body)).not.toContain("DecoyLinkToken");
    expect(JSON.stringify(h.db.tripwires)).not.toContain("DecoyLinkToken");
    expect(JSON.stringify(h.db.audits, (_k, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain("DecoyLinkToken");
  });
});

describe("Security Centre reading", () => {
  it("lets any passkey admin read while PRIVILEGED_ADMIN_IDS is unset (interim), not TOTP admins", async () => {
    await request(app(fresh(5))).get("/api/admin/security/incidents").expect(200);
    await request(app({ id: 5, role: "ADMIN", adminMethod: "totp", authenticatedAt: nowSec() })).get("/api/admin/security/incidents").expect(403);
  });

  it("is closed to impersonated and non-admin sessions", () => {
    expect(canReadSecurity({ ...fresh(), imp: true })).toBe(false);
    expect(canReadSecurity({ ...fresh(), role: "OWNER" })).toBe(false);
    expect(canActSecurity(stale())).toBe(false);
  });

  it("records who viewed incident evidence and a user's sessions", async () => {
    await request(app(fresh())).get("/api/admin/security/incidents/si_testincident01").expect(200);
    await request(app(fresh())).post("/api/admin/security/users/lookup").send({ q: "owner@example.test" }).expect(200);
    expect(audits("SECURITY_EVIDENCE_VIEW").map((r) => r.entity)).toEqual(["security_incident:si_testincident01", "user:9"]);
  });

  describe("customer security tab", () => {
    const at = new Date("2026-12-22T14:06:00Z");
    const incident = (ref: string, extra: object) => ({ ref, ruleKey: "R9", severity: "P1", subjectType: "provider", subjectKey: "coral", subjectLabel: "Coral", status: "OPEN", firstSeenAt: at, lastSeenAt: at, eventCount: 1, evidence: { summary: {} }, ...extra });

    it("links alerts from an IP this account used, and only those", async () => {
      h.db.audits.push(
        { id: 900n, actorId: 9, action: "USER_LOGIN", ip: "203.0.113.7", ua: "curl", afterJson: { success: true }, createdAt: at },
        { id: 901n, actorId: 10, action: "USER_LOGIN", ip: "198.51.100.1", ua: "x", afterJson: { success: true }, createdAt: at },
      );
      h.db.incidents.push(
        incident("si_callback0001", { evidence: { summary: { lastIp: "203.0.113.7" } } }),
        incident("si_ipalert00001", { ruleKey: "R1", subjectType: "ip", subjectKey: "203.0.113.7" }),
        incident("si_unrelated001", { evidence: { summary: { lastIp: "198.51.100.1" } } }),
        incident("si_noaddress001", { evidence: null }),
      );
      const res = await request(app(stale())).get("/api/admin/security/customers/9").expect(200);
      expect(res.body.incidents.about.map((i: any) => i.ref)).toEqual(["si_testincident01"]);
      expect(res.body.incidents.sameIp.map((i: any) => i.ref).sort()).toEqual(["si_callback0001", "si_ipalert00001"]);
      expect(res.body.addresses).toMatchObject([{ ip: "203.0.113.7", count: 1 }]);
      expect(res.body.signIns).toHaveLength(1);
      expect(res.body.sessions).toHaveLength(1);
      expect(res.body.incidents.sameIp[0]).not.toHaveProperty("evidence");
      expect(res.text).not.toContain("argon-9");
    });

    it("refuses admins without Security Centre access and unknown accounts", async () => {
      await request(app({ id: 1, role: "ADMIN" })).get("/api/admin/security/customers/9").expect(403);
      await request(app({ ...fresh(), role: "OWNER" })).get("/api/admin/security/customers/9").expect(403);
      await request(app({ ...fresh(), imp: true })).get("/api/admin/security/customers/9").expect(403);
      await request(app(fresh())).get("/api/admin/security/customers/99999").expect(404);
      await request(app(fresh())).get("/api/admin/security/customers/abc").expect(400);
    });

    it("records who looked", async () => {
      await request(app(fresh(77))).get("/api/admin/security/customers/9").expect(200);
      expect(audits("SECURITY_EVIDENCE_VIEW").map((r) => r.entity)).toContain("user:9");
    });
  });

  it("shows each admin's access state without secrets, and records the view", async () => {
    h.db.users.push({ id: 1, email: "daniel@example.test", role: "ADMIN", name: "Daniel" });
    h.db.passkeys.push({ id: 5, userId: 1, createdAt: new Date() }, { id: 6, userId: 1, createdAt: new Date() });
    const res = await request(app(fresh())).get("/api/admin/security/privileged").expect(200);
    const me = res.body.admins.find((a: any) => a.userId === 1);
    expect(me).toMatchObject({ passkeys: 2, backupReady: true });
    expect(me.email).not.toBe("daniel@example.test");
    expect(audits("SECURITY_EVIDENCE_VIEW").map((r) => r.entity)).toContain("privileged-admins");
  });

  it("lists payout holds, marking those placed by a rule", async () => {
    h.db.ownerPayoutControls.push({ ownerId: 9, holdAt: new Date(), holdReason: "Takeover chain (security rule R3)", holdById: null });
    const res = await request(app(fresh())).get("/api/admin/security/money").expect(200);
    expect(res.body.holds.map((x: any) => [x.userId, x.byRule])).toEqual([[11, false], [9, true]]);
  });

  it("reports posture states only", async () => {
    const res = await request(app(fresh())).get("/api/admin/security/posture").expect(200);
    expect(res.body.instances.length).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toMatch(/JWT_SECRET=|secret":"[^"]{8,}/);
  });

  it("lists the open queue by severity", async () => {
    const res = await request(app(fresh())).get("/api/admin/security/incidents").expect(200);
    expect(res.body.incidents[0]).toMatchObject({ ref: "si_testincident01", ruleTitle: "Account targeted" });
  });
});


describe("R9 callback review", () => {
  const path = "/api/admin/security/incidents/si_testincident01";
  const queue = "/api/admin/security/incidents?status=escalated";
  beforeEach(() => {
    Object.assign(h.db.incidents[0], { ruleKey: "R9", severity: "P1", subjectType: "provider", evidence: { summary: { transactionRef: "****1001" } } });
  });

  it("keeps the investigation and removes resolved incidents from escalation", async () => {
    const api = request(app(fresh()));
    for (const action of ["NOTE", "ESCALATE"]) {
      await api.post(path + "/investigation").send({ action, note: "Review " + action }).expect(200);
    }
    expect((await api.get(queue).expect(200)).body.incidents).toMatchObject([{ escalated: true, status: "ACKNOWLEDGED" }]);
    await api.post(path + "/resolve").send({ resolution: "RESOLVED", note: "Reconciled" }).expect(200);
    expect((await api.get(queue).expect(200)).body.incidents).toEqual([]);
    const detail = await api.get(path).expect(200);
    expect(detail.body.incident.investigation.map((item: any) => item.note)).toEqual(["Review NOTE", "Review ESCALATE", "Reconciled"]);
    await api.post(path + "/investigation").send({ action: "NOTE", note: reason }).expect(409);
  });

  it("requires a fresh passkey and rejects escalation of unrelated incidents", async () => {
    await request(app(stale())).post(path + "/investigation").send({ action: "ESCALATE", note: reason }).expect(403);
    h.db.incidents[0].ruleKey = "R2";
    await request(app(fresh())).post(path + "/investigation").send({ action: "ESCALATE", note: reason }).expect(400);
    expect(h.db.incidents[0].status).toBe("OPEN");
  });

  it("does not let a masked reference or query parameter select a financial record", async () => {
    await request(app(fresh())).get(path + "/transaction?id=101").expect(404);
  });

  it("uses the internal payout ID and includes provider events without raw data", async () => {
    h.db.incidents[0].evidence.summary.linkedRecord = { kind: "disbursement", id: 77 };
    const now = new Date();
    const findUnique = vi.fn(async () => ({
      sourceType: "TOUR_BOOKING", sourceId: 5, currency: "TZS", amount: 200000, status: "PROCESSING",
      createdAt: now, events: [{ eventType: "AMOUNT_MISMATCH", createdAt: now, payload: "sensitive" }],
    }));
    h.db.prisma.disbursement = { findUnique };
    try {
      const response = await request(app(fresh())).get(path + "/transaction?id=101").expect(200);
      expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 77 } }));
      expect(response.body.entries).toContainEqual(expect.objectContaining({ title: "AMOUNT_MISMATCH" }));
      expect(response.text).not.toContain("sensitive");
    } finally {
      delete h.db.prisma.disbursement;
    }
  });
});
