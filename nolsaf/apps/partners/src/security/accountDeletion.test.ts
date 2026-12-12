import { beforeEach, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: request }));
import { closeAccount, fetchDeletionReview, parseDeletionReview } from "./accountDeletion";
beforeEach(() => request.mockReset());
const review = { eligible: true, confirmationName: "Saved Name", blockers: [], checkedAt: "2026-12-12T00:00:00Z" };
it("loads real eligibility and closes through the canonical API with confirmation", async () => {
  request.mockResolvedValueOnce({ ok: true, review }); expect(await fetchDeletionReview("session")).toEqual(review);
  expect(request).toHaveBeenCalledWith("/api/account/deletion-review", { token: "session" });
  request.mockResolvedValueOnce({ ok: true }); await closeAccount("session", " Saved Name ");
  expect(request).toHaveBeenLastCalledWith("/api/account", { token: "session", method: "DELETE", body: { confirmationName: "Saved Name" } });
});
it("does not interpret missing acknowledgment or missing eligibility as success", async () => {
  request.mockResolvedValue({}); await expect(closeAccount("session", "Saved Name")).rejects.toThrow(); await expect(fetchDeletionReview("session")).rejects.toThrow();
});
it("rejects malformed and contradictory eligibility responses", () => {
  expect(() => parseDeletionReview({ ...review, eligible: false })).toThrow();
  expect(() => parseDeletionReview({ ...review, confirmationName: "" })).toThrow();
  expect(() => parseDeletionReview({ ...review, checkedAt: "not-a-date" })).toThrow();
  const blocker = { code: "BOOKINGS", title: "Active bookings", count: 2, action: "Complete the bookings.", href: "/owner/bookings" };
  expect(parseDeletionReview({ ...review, eligible: false, blockers: [blocker] }).blockers[0].count).toBe(2);
  expect(() => parseDeletionReview({ ...review, blockers: [blocker] })).toThrow();
  expect(() => parseDeletionReview({ ...review, eligible: false, blockers: [{ ...blocker, count: "2" }] })).toThrow();
  expect(() => parseDeletionReview({ ...review, eligible: false, blockers: [{ ...blocker, href: "//outside.test" }] })).toThrow();
});
