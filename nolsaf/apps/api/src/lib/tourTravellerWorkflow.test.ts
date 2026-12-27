import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ create: vi.fn(), publish: vi.fn() }));
vi.mock("./notifications.js", () => ({ createUserNotification: h.create, publishUserNotification: h.publish }));
import { permitHistory, resetChangedTravellerPermit, saveTravellerRoster, travellerFeedbackTarget } from "./tourTravellerWorkflow.js";
beforeEach(() => { vi.clearAllMocks(); h.create.mockResolvedValue({ id: 1 }); });
const booking = { id: 9, operatorAgentId: 3, bookingCode: "TOURABC123", paymentStatus: "PAID", updatedAt: new Date("2026-12-12T09:00:00Z") };
it("ties feedback to the opaque booking reference plus the traveller's member ID", () => {
  const target = travellerFeedbackTarget(booking, "member-1");
  expect(target.action).toMatchObject({ screen: "TravellerGroups", params: { memberId: "member-1", tourBookingRef: target.tourBookingRef } });
  expect(target.tourBookingRef).toMatch(/^tr_[\w-]{22}$/); expect(target.tourBookingId).toBe(9);
});
it("resets prior permit decisions when identity documents change, preserving history", () => {
  const previous = { fullName: "Guest", documentNumber: "A123", permitStatus: "APPROVED", permitHistory: [{ id: "old", status: "APPROVED" }] };
  const changed = resetChangedTravellerPermit(previous, { ...previous, documentNumber: "B456" }, "2026-12-12T10:00:00Z");
  expect(changed.permitStatus).toBe("NOT_STARTED"); expect(changed.permitHistory).toHaveLength(2); expect(changed.permitHistory[0].id).toBe("old");
  expect(resetChangedTravellerPermit(previous, { ...previous, phone: "+255700000000" }, "now").permitStatus).toBe("APPROVED");
});
it("keeps separate, bounded processing events", () => {
  const entries = permitHistory({ permitHistory: Array.from({ length: 50 }, (_, id) => ({ id: String(id) })) }, "PROCESSING", "Received", 3, "2026-12-12T10:00:00Z");
  expect(entries).toHaveLength(50); expect(entries[49]).toMatchObject({ status: "PROCESSING", note: "Received", byAgentId: 3 });
});
function database(count = 1) { const tx = { tourBooking: { updateMany: vi.fn().mockResolvedValue({ count }) }, agent: { findUnique: vi.fn().mockResolvedValue({ userId: 7 }) } }; return { tx, db: { $transaction: vi.fn((work: any) => work(tx)) } }; }
it("saves a traveller submission and operator notification within one transaction", async () => {
  const { db, tx } = database(); await saveTravellerRoster(db, booking, 4, { groupMembers: [] }, "member-1", "UPDATED");
  expect(tx.tourBooking.updateMany).toHaveBeenCalledWith({ where: { id: 9, customerId: 4, updatedAt: booking.updatedAt }, data: { metadata: { groupMembers: [] } } });
  expect(h.create).toHaveBeenCalledWith(tx, 7, "agent_traveller_roster_updated", expect.objectContaining({ tourBookingId: 9, memberId: "member-1" }));
  expect(h.publish).toHaveBeenCalledTimes(1); expect(JSON.stringify(h.create.mock.calls[0][3])).not.toMatch(/passport|documentNumber|documentUrl/);
});
it("does not overwrite simultaneous permit changes or notify for a failed save", async () => {
  const { db } = database(0); await expect(saveTravellerRoster(db, booking, 4, {}, "member-1", "UPDATED")).rejects.toMatchObject({ status: 409 });
  expect(h.create).not.toHaveBeenCalled(); expect(h.publish).not.toHaveBeenCalled();
});
it("does not alert the paid-booking operator workspace for an unpaid draft", async () => {
  const { db } = database(); await saveTravellerRoster(db, { ...booking, paymentStatus: "PENDING" }, 4, {}, "member-1", "ADDED"); expect(h.create).not.toHaveBeenCalled();
});
