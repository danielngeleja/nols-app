import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: vi.fn() }));
import { apiRequest } from "@nolsaf/native-ui";
import { activityChecks, bookingPlan, fetchWorkBooking, respondBookingCase, saveBookingRating, updateBookingActivity, validateBookingPickup, workStage, type WorkBooking } from "./operatorBookingOperations";
const request = vi.mocked(apiRequest), ref = "tr_abcdefghijklmnopqrstuv";
const row = (): WorkBooking => ({ id: 9, ref, title: "Safari", status: "CONFIRMED", tripDate: null, metadata: {}, activityPlan: [{ day: 1, label: "Day 1", items: [{ id: "d1-1-drive", label: "Drive" }] }] });
const detail = (item = row()) => ({ ok: true, item });
beforeEach(() => request.mockReset());

describe("native tour operation actions", () => {
  it("keeps operator completion separate from final completion and cancellation", () => {
    expect(workStage({ ...row(), status: "OPERATOR_COMPLETED", completedAt: "2026-12-12T10:00:00Z" })).toBe("review");
    expect(workStage({ ...row(), status: "COMPLETED" })).toBe("completed");
    expect(workStage({ ...row(), status: "REFUNDED", metadata: { pickupValidation: { validated: true } } })).toBe("cancelled");
    expect(workStage({ ...row(), status: "UNRECOGNISED" })).toBe("other");
  });
  it("does not fabricate a checklist or accept duplicate task IDs", () => {
    expect(bookingPlan({ ...row(), activityPlan: undefined })).toEqual([]);
    expect(bookingPlan({ ...row(), activityPlan: [row().activityPlan![0], row().activityPlan![0]] })).toEqual([]);
  });
  it("normalizes only recorded timestamps from both web metadata shapes", () => {
    expect(activityChecks({ ...row(), metadata: { activityProgress: { checks: { a: { checkedAt: "2026-12-12T10:00:00Z" }, bad: true } } } })).toEqual({ a: "2026-12-12T10:00:00Z" });
  });
  it("requires an opaque booking reference and rejects another booking's response", async () => {
    await expect(fetchWorkBooking("token", "9")).rejects.toThrow(/valid booking link/); expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(detail({ ...row(), ref: "tr_otherbookingreference00" }));
    await expect(fetchWorkBooking("token", ref)).rejects.toThrow(/verified/);
  });
  it("posts the same strict checklist body as web and confirms persisted metadata", async () => {
    const after = { ...row(), status: "OPERATOR_COMPLETED", metadata: { activityProgress: { lockedAt: "2026-12-12T10:00:00Z", checks: { "d1-1-drive": { checkedAt: "2026-12-12T10:00:00Z" } } } } };
    request.mockResolvedValueOnce(detail()).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(detail(after));
    expect((await updateBookingActivity("token", ref, "d1-1-drive", true)).status).toBe("OPERATOR_COMPLETED");
    expect(request).toHaveBeenNthCalledWith(2, `/api/agent/tour-bookings/${ref}/activity-checks`, { token: "token", method: "POST", body: { activityId: "d1-1-drive", checked: true, totalActivities: 1 } });
  });
  it("reopens an unfinished task and reads the saved removal", async () => {
    const before = row(); before.metadata = { activityProgress: { checks: { "d1-1-drive": { checkedAt: "2026-12-12T10:00:00Z" } } } };
    request.mockResolvedValueOnce(detail(before)).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(detail());
    expect(activityChecks(await updateBookingActivity("token", ref, "d1-1-drive", false))).toEqual({});
  });
  it("blocks a stale activity or locked booking before any write", async () => {
    request.mockResolvedValueOnce(detail()); await expect(updateBookingActivity("token", ref, "not-in-plan", true)).rejects.toThrow(/itinerary changed/); expect(request).toHaveBeenCalledTimes(1);
    request.mockReset(); request.mockResolvedValueOnce(detail({ ...row(), status: "OPERATOR_COMPLETED" })); await expect(updateBookingActivity("token", ref, "d1-1-drive", false)).rejects.toThrow(/locked/); expect(request).toHaveBeenCalledTimes(1);
  });
  it("does not automatically retry an ambiguous task save or show optimistic success", async () => {
    request.mockResolvedValueOnce(detail()).mockRejectedValueOnce(new Error("Connection lost"));
    await expect(updateBookingActivity("token", ref, "d1-1-drive", true)).rejects.toThrow("Connection lost"); expect(request).toHaveBeenCalledTimes(2);
    request.mockReset(); request.mockResolvedValueOnce(detail()).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(detail());
    await expect(updateBookingActivity("token", ref, "d1-1-drive", true)).rejects.toThrow(/could not be confirmed/);
  });
  it("validates pickup with the real suffix endpoint and reads back the result", async () => {
    const after = row(); after.status = "IN_PROGRESS"; after.metadata = { pickupValidation: { validated: true, validatedAt: "2026-12-12T10:00:00Z" } };
    request.mockResolvedValueOnce(detail()).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(detail(after));
    expect(workStage(await validateBookingPickup("token", ref, "ABC123"))).toBe("live");
    expect(request).toHaveBeenNthCalledWith(2, `/api/agent/tour-bookings/${ref}/validate-pickup`, { token: "token", method: "POST", body: { codeSuffix: "ABC123" } });
  });
  it("blocks invalid code lengths and pickup for closed tours", async () => {
    await expect(validateBookingPickup("token", ref, "ABC")).rejects.toThrow(/six/); expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(detail({ ...row(), status: "REFUNDED" })); await expect(validateBookingPickup("token", ref, "ABC123")).rejects.toThrow(/closed/); expect(request).toHaveBeenCalledTimes(1);
  });
  it("saves a case response and reloads the authoritative case list", async () => {
    request.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: true, cases: [{ id: 2, status: "ACKNOWLEDGED" }] });
    expect((await respondBookingCase("token", ref, 2, "ACKNOWLEDGE", " Received "))[0].status).toBe("ACKNOWLEDGED");
    expect(request).toHaveBeenNthCalledWith(1, `/api/agent/tour-bookings/${ref}/cases/2/action`, { token: "token", method: "POST", body: { action: "ACKNOWLEDGE", message: "Received" } });
  });
  it("sends all five review ratings to the web endpoint and verifies readback", async () => {
    const ratings = { taskQuality: 4, punctuality: 5, attentionToDetail: 4, communication: 5, professionalism: 4 };
    request.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce(detail({ ...row(), metadata: { agentCompletionRating: ratings } }));
    await saveBookingRating("token", ref, ratings, " Delivered ");
    expect(request).toHaveBeenNthCalledWith(1, `/api/agent/tour-bookings/${ref}/completion-rating`, { token: "token", method: "POST", body: { ...ratings, comment: "Delivered" } });
  });
  it("blocks partial ratings and empty case responses", async () => {
    await expect(saveBookingRating("token", ref, { taskQuality: 5 }, "")).rejects.toThrow(/each area/);
    await expect(respondBookingCase("token", ref, 2, "RESOLVE", " ")).rejects.toThrow(/response/); expect(request).not.toHaveBeenCalled();
  });
});
