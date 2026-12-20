import { describe, expect, it, vi } from "vitest";
import { closeReport, currentDisputeReason, holdDecisionRefusal, openReports, reportableReasons, reportProblem } from "./problems.js";

/** In-memory tenancy events, enough for reporting and closing. */
function db() {
  const events: any[] = [];
  let id = 0;
  return {
    events,
    tenancy: { updateMany: vi.fn(async (_args: any) => ({ count: 1 })), findUnique: vi.fn(async () => null) },
    propertyAvailabilityBlock: { deleteMany: vi.fn(), findMany: vi.fn(async () => []), create: vi.fn(), updateMany: vi.fn() },
    tenancyEvent: {
      create: vi.fn(async ({ data }: any) => { events.push({ id: ++id, createdAt: new Date(), ...data }); return data; }),
      findMany: vi.fn(async ({ where }: any) => events.filter((e) => (!where?.type || e.type === where.type) && (!where?.tenancyId?.in || where.tenancyId.in.includes(e.tenancyId))).sort((a, b) => b.id - a.id)),
      findFirst: vi.fn(async ({ where }: any) => [...events].reverse().find((e) => e.tenancyId === where.tenancyId && e.type === where.type) ?? null),
    },
  };
}

const active = { id: 7, status: "ACTIVE", version: 3, payoutStatus: "RELEASED", propertyId: 1 };
const moveIn = { id: 8, status: "MOVE_IN", version: 2, payoutStatus: "HELD", propertyId: 1 };

describe("problem reasons", () => {
  it("offers each side only its own reasons for the stage it is at", () => {
    const tenantLiving = reportableReasons("TENANT", "ACTIVE").map((r) => r.code);
    expect(tenantLiving).toContain("REPAIRS");
    expect(tenantLiving).toContain("TENANT_DANGER");
    expect(tenantLiving).not.toContain("KEYS_NOT_GIVEN");
    expect(tenantLiving).not.toContain("RENT_LATE");
    expect(reportableReasons("LANDLORD", "MOVE_IN").map((r) => r.code)).toContain("BALANCE_UNPAID");
    // Already frozen: no second freeze, but danger can still be reported.
    const frozen = reportableReasons("TENANT", "DISPUTED");
    expect(frozen.some((r) => r.severity === "HOLD")).toBe(false);
    expect(frozen.map((r) => r.code)).toContain("TENANT_DANGER");
  });

  it("a repair freezes nothing and waits for NoLSAF to close it", async () => {
    const d = db();
    const result = await reportProblem(d, active, "TENANT", 5, { code: "REPAIRS", note: "The kitchen tap leaks all night" });
    expect(result).toMatchObject({ severity: "ISSUE", frozen: false });
    expect(d.tenancy.updateMany).not.toHaveBeenCalled();
    const open = await openReports(d, [7]);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ code: "REPAIRS", side: "TENANT", label: "Something needs repair" });
  });

  it("danger holds the landlord's payout but not the tenancy", async () => {
    const d = db();
    const result = await reportProblem(d, { ...active, payoutStatus: "READY" }, "TENANT", 5, { code: "TENANT_DANGER", note: "The landlord threatened me tonight" });
    expect(result).toMatchObject({ severity: "EMERGENCY", frozen: false });
    expect(d.tenancy.updateMany.mock.calls[0][0].data).toEqual({ payoutStatus: "REVIEW" });
  });

  it("no keys freezes the tenancy and the first month", async () => {
    const d = db();
    const result = await reportProblem(d, moveIn, "TENANT", 5, { code: "KEYS_NOT_GIVEN", note: "Nobody came with the keys today" });
    expect(result.frozen).toBe(true);
    expect(d.tenancy.updateMany.mock.calls[0][0].data).toMatchObject({ status: "DISPUTED", payoutStatus: "REVIEW" });
    const dispute = await currentDisputeReason(d, 8);
    expect(dispute).toMatchObject({ code: "KEYS_NOT_GIVEN", side: "TENANT", statusBefore: "MOVE_IN" });
  });

  it("refuses a reason from the other side or the wrong stage", async () => {
    await expect(reportProblem(db(), active, "TENANT", 5, { code: "RENT_LATE", note: "Testing the wrong side here" })).rejects.toThrow("Choose what the problem is.");
    await expect(reportProblem(db(), active, "TENANT", 5, { code: "KEYS_NOT_GIVEN", note: "Keys after moving in already" })).rejects.toThrow(/cannot be reported/);
  });
});

describe("admin decisions answer the reason", () => {
  const keys = { code: "KEYS_NOT_GIVEN", outcomes: ["CONTINUE", "CANCEL_REFUND", "CANCEL_REVIEW"] as any };
  const noShow = { code: "TENANT_NO_SHOW", outcomes: ["CONTINUE", "CANCEL_REVIEW"] as any };

  it("needs an outcome that fits, with matching status and payout", () => {
    expect(holdDecisionRefusal(keys, { to: "ACTIVE", payout: "READY" })).toMatch(/Choose an outcome/);
    expect(holdDecisionRefusal(keys, { outcome: "CANCEL_REFUND", to: "CANCELLED", payout: "REFUND_DUE" })).toBeNull();
    expect(holdDecisionRefusal(keys, { outcome: "CANCEL_REFUND", to: "CANCELLED", payout: "READY" })).toMatch(/first month/);
    expect(holdDecisionRefusal(keys, { outcome: "CONTINUE", to: "CANCELLED", payout: "READY" })).toMatch(/where the tenancy goes/);
    // A tenant no-show never refunds the tenant as if the landlord failed.
    expect(holdDecisionRefusal(noShow, { outcome: "CANCEL_REFUND", to: "CANCELLED", payout: "REFUND_DUE" })).toMatch(/does not fit/);
  });

  it("older free-text disputes keep the open decision", () => {
    expect(holdDecisionRefusal({ code: null, outcomes: [] }, { to: "ACTIVE", payout: "READY" })).toBeNull();
  });

  it("closes a report only with an outcome that fits it, once", async () => {
    const d = db();
    const { ref } = await reportProblem(d, active, "LANDLORD", 9, { code: "DAMAGE", note: "Broken window in the bedroom" });
    await expect(closeReport(d, active, 1, { ref, outcome: "FIXED", note: "Checked with both sides" })).rejects.toThrow(/does not fit/);
    await closeReport(d, active, 1, { ref, outcome: "CLAIM", note: "Tenant agreed to pay for the glass" });
    expect(await openReports(d, [7])).toHaveLength(0);
    await expect(closeReport(d, active, 1, { ref, outcome: "CLAIM", note: "Closing it a second time" })).rejects.toThrow(/already closed/);
  });

  it("FREEZE turns a report into a dispute", async () => {
    const d = db();
    const { ref } = await reportProblem(d, active, "TENANT", 5, { code: "UTILITIES", note: "No water for five days now" });
    const result = await closeReport(d, active, 1, { ref, outcome: "FREEZE", note: "Landlord not answering, freezing" });
    expect(result.frozen).toBe(true);
    expect(d.tenancy.updateMany.mock.calls[0][0].data).toMatchObject({ status: "DISPUTED" });
    expect(await currentDisputeReason(d, 7)).toMatchObject({ code: "UTILITIES", side: "ADMIN" });
  });
});
