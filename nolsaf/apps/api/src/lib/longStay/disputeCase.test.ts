import { describe, expect, it, vi } from "vitest";
import { addWorkingDays, alertLateDisputes, disputeCaseOf, disputeViewFor, unheardRefusal } from "./disputeCase.js";
import { PROBLEM_REASONS } from "./problemReasons.js";

const AT = new Date("2026-12-22T09:00:00Z"); // Tuesday noon in Tanzania
const frozen = (code: string | null, actorRole = "TENANT", side: string | undefined = "TENANT") => ({ type: "STATUS_DISPUTED", actorRole, createdAt: AT, data: { code, side, note: "private words" } });
const reply = (actorRole = "LANDLORD") => ({ type: "DISPUTE_REPLY", actorRole, createdAt: new Date("2026-12-23T09:00:00Z"), data: { text: "The keys were at the gate" } });

describe("a frozen booking as a case", () => {
  it("asks the other side for 48 hours and decides in 5 working days", () => {
    const found = disputeCaseOf([frozen("KEYS_NOT_GIVEN")])!;
    expect(found).toMatchObject({ reporter: "TENANT", respondent: "LANDLORD", reply: null });
    expect(found.replyBy!.toISOString()).toBe("2026-12-24T09:00:00.000Z");
    expect(found.decideBy.toISOString()).toBe("2026-12-29T09:00:00.000Z");
    // 22:30 UTC on Friday is already Saturday in Tanzania.
    expect(addWorkingDays(new Date("2026-12-25T22:30:00Z"), 1).toISOString()).toBe("2026-12-27T22:30:00.000Z");
  });
  it("counts from the latest freeze, and still asks when an admin froze the report", () => {
    const found = disputeCaseOf([frozen("KEYS_NOT_GIVEN"), reply(), frozen("RENT_LATE", "ADMIN", "LANDLORD")])!;
    expect(found).toMatchObject({ reporter: "LANDLORD", respondent: "TENANT", reply: null });
  });
  it.each(["TENANT_DANGER", "LANDLORD_ENTRY", "TENANT_MONEY", "TENANT_OTHER", "ILLEGAL_USE", "LANDLORD_DANGER"])("keeps %s private", (code) => {
    const side = PROBLEM_REASONS[code].side;
    const other = side === "TENANT" ? "LANDLORD" : "TENANT";
    const found = disputeCaseOf([frozen(code, "ADMIN", side)])!;
    expect(found.respondent).toBeNull();
    expect(disputeViewFor(found, other)).toMatchObject({ label: null, canReply: false, replyBy: null });
  });
  it("shows each side only its own part", () => {
    const found = disputeCaseOf([frozen("KEYS_NOT_GIVEN"), reply()])!;
    expect(disputeViewFor(found, "LANDLORD")).toMatchObject({ label: "No keys or no access", canReply: false, replied: { text: "The keys were at the gate" } });
    const reporter = disputeViewFor(found, "TENANT");
    expect(reporter).toMatchObject({ mine: true, canReply: false, replied: null });
    expect(JSON.stringify(reporter)).not.toMatch(/gate|private words/);
  });
});

describe("deciding against a side", () => {
  const cancel = { to: "CANCELLED", payout: "REFUND_DUE" };
  const early = new Date("2026-12-23T09:00:00Z");
  const found = disputeCaseOf([frozen("KEYS_NOT_GIVEN")]);
  it("waits for the answer, the 48 hours, or a phone call", () => {
    expect(unheardRefusal(found, cancel, early)).toMatch(/landlord has not answered/);
    expect(unheardRefusal(found, { ...cancel, heard: true }, early)).toBeNull();
    expect(unheardRefusal(found, cancel, new Date("2026-12-24T09:00:00Z"))).toBeNull();
    expect(unheardRefusal(disputeCaseOf([frozen("KEYS_NOT_GIVEN"), reply()]), cancel, early)).toBeNull();
  });
  it("never delays letting the booking continue, or a private report", () => {
    expect(unheardRefusal(found, { to: "ACTIVE", payout: "READY" }, early)).toBeNull();
    expect(unheardRefusal(disputeCaseOf([frozen("TENANT_DANGER")]), cancel, early)).toBeNull();
  });
});

describe("late decisions", () => {
  it("alerts once, only after 5 working days", async () => {
    const events: any[] = [{ tenancyId: 7, ...frozen("KEYS_NOT_GIVEN") }];
    const db = {
      tenancy: { findMany: vi.fn(async () => [{ id: 7, publicRef: "tn_x", propertyId: 1 }]) },
      tenancyEvent: { findMany: vi.fn(async () => events), create: vi.fn(async ({ data }: any) => { events.push({ createdAt: new Date(), ...data }); }) },
    };
    const alert = vi.fn(async () => undefined);
    await alertLateDisputes(db, new Date("2026-12-28T12:00:00Z"), alert);
    expect(alert).not.toHaveBeenCalled();
    await alertLateDisputes(db, new Date("2026-12-29T09:00:00Z"), alert);
    await alertLateDisputes(db, new Date("2026-12-30T09:00:00Z"), alert);
    expect(alert).toHaveBeenCalledTimes(1);
  });
});
