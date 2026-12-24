import { describe, expect, it, vi } from "vitest";
import { contactOf, progressOf, rankPartners, visitOrigins, visitPartners, visitProgress } from "./salesVisitQueue.js";

const now = new Date("2026-12-24T09:00:00Z"), hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const contract = [{ status: "ACTIVE", startsAt: new Date("2026-01-01"), expiresAt: new Date("2027-12-31") }];
const partner = (id: number, name: string, regionId: number | null, more: object = {}) => ({ id, agentCode: `NSA-${id}`, regionId, salesLines: "STAYS,LONG_STAY", user: { fullName: name, name, suspendedAt: null, isDisabled: false }, contracts: contract, ...more });

describe("who could go", () => {
  it("puts the partner who knows the owner first, then the region, then the least busy", async () => {
    const db: any = {
      salesPartnerProfile: { findMany: vi.fn(async () => [
        partner(1, "Far", 9), partner(2, "Near busy", 1), partner(3, "Near free", 1), partner(4, "Knows", 9),
        partner(5, "No agreement", 1, { contracts: [] }), partner(6, "Suspended", 1, { user: { name: "S", suspendedAt: now, isDisabled: false } }), partner(7, "Tours only", 1, { salesLines: "TOURS" }),
      ]) },
      salesRegion: { findMany: vi.fn(async () => [{ id: 1, name: "Arusha" }, { id: 9, name: "Lake" }]) },
      salesVisitRequest: { findMany: vi.fn(async () => [{ assignedPartnerId: 2, leadId: 20 }, { assignedPartnerId: 3, leadId: 30 }]) },
      salesLead: { findMany: vi.fn(async ({ where }: any) => (where.contactPhoneNormalized ? [{ salesPartnerId: 4 }] : [{ id: 20 }])) },
    };
    const out = await visitPartners(db, { regionId: 1, contactPhoneNormalized: "255754210936" }, now);
    expect(out.map((p) => [p.name, p.toCall])).toEqual([["Knows", 0], ["Near free", 0], ["Near busy", 1], ["Far", 0]]);
    expect(out[1]).toMatchObject({ region: "Arusha", near: true, knows: false });
    expect(JSON.stringify(out)).not.toContain('"id"');
  });
});

it("puts whoever's link brought the owner before the region, and after someone who knows them", () => {
  const p = (name: string, more: object) => ({ code: name, name, region: null, near: false, knows: false, sent: false, toCall: 0, ...more });
  expect(rankPartners([p("near", { near: true }), p("sent", { sent: true, toCall: 3 }), p("knows", { knows: true })]).map((x) => x.name)).toEqual(["knows", "sent", "near"]);
});
it("says which event and which partner a request came from", async () => {
  const db: any = { auditLog: { findMany: vi.fn(async () => [{ entityId: 7, afterJson: { visitRequestId: 1, partnerId: 3 } }, { entityId: 7, afterJson: { visitRequestId: 99 } }]) }, salesEvent: { findMany: vi.fn(async () => [{ id: 7, name: "Kili run" }]) } };
  expect([...(await visitOrigins(db, [{ id: 1, createdAt: now }, { id: 2, createdAt: now }]))]).toEqual([[1, { event: "Kili run", partnerId: 3 }]]);
});

describe("how far it has come", () => {
  it("reads the partner's lead", () => {
    const at = (status: string, visited: Date | null = null, hours = 1) => progressOf({ status, lostReason: "Not interested" }, visited, hoursAgo(hours), now);
    expect([at("NEW"), at("CONTACTED"), at("CONTACTED", now), at("NEW", now), at("CONVERTED"), at("LOST")].map((p) => p.stage)).toEqual(["GIVEN", "CALLED", "VISITED", "VISITED", "JOINED", "ENDED"]);
    expect([at("NEW", null, 47).late, at("NEW", null, 48).late, at("CONTACTED", null, 90).late]).toEqual([false, true, false]);
    expect([at("LOST").why, at("CONTACTED").why]).toEqual(["Not interested", null]);
  });
  it("counts a recorded call even when the lead still says new", () => {
    const did = (type: string, h: number, createdById = 5, description = type) => ({ type, description, createdById, createdAt: hoursAgo(h) });
    const none = contactOf([did("NOTE", 60, 1, "Call the owner"), did("NOTE", 50, 5, "Called, no answer.")], 5);
    expect(none).toMatchObject({ calledAt: null, followedUpAt: null, last: { text: "Called, no answer." } });
    expect(progressOf({ status: "NEW", lostReason: null }, null, hoursAgo(60), now, none)).toMatchObject({ stage: "GIVEN", late: true });
    const once = contactOf([did("CALL", 40)], 5), twice = contactOf([did("CALL", 40), did("CALL", 10), did("STATUS_CHANGED", 5)], 5, now);
    expect(progressOf({ status: "NEW", lostReason: null }, null, hoursAgo(60), now, once)).toMatchObject({ stage: "CALLED", late: false });
    expect([once.followedUpAt, twice.calledAt, twice.followedUpAt, twice.last?.text, twice.nextAt]).toEqual([null, hoursAgo(40), hoursAgo(10), "CALL", now]);
  });
  it("gives each step its time, also when Called was set by hand", () => {
    const moved = { type: "STATUS_CHANGED", description: "Status changed from NEW to CONTACTED.", createdById: 5, createdAt: hoursAgo(3) };
    expect(contactOf([moved], 5)).toMatchObject({ calledAt: hoursAgo(3), followedUpAt: null });
    expect(contactOf([{ ...moved, description: "Status changed from NEW to LOST." }], 5).calledAt).toBeNull();
    expect(progressOf({ status: "CONVERTED", lostReason: null, convertedAt: hoursAgo(1) }, null, hoursAgo(9), now).joinedAt).toEqual(hoursAgo(1));
  });
  it("asks the database nothing when nothing was given", async () => {
    expect((await visitProgress({} as any, [{ leadId: null, assignedAt: null }], now)).size).toBe(0);
  });
});
