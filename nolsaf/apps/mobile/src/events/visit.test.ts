import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: async (k: string) => store.get(k) ?? null, setItem: async (k: string, v: string) => void store.set(k, v) } }));
vi.mock("../lib/apiClient", () => ({ apiRequest }));

const partner = "a".repeat(32), mine = "b".repeat(32), code = "0123456789abcdef0123";
beforeEach(() => { store.clear(); apiRequest.mockReset(); vi.resetModules(); });

describe("who sent the guest", () => {
  it("keeps the partner of a shared link and sends it with the booking", async () => {
    const visit = await import("./visit");
    apiRequest.mockResolvedValueOnce({ token: partner });
    void visit.noteEventOpened({ slug: "kili", by: code, channel: "whatsapp" }, null);
    // Asked at once: the answer is waited for.
    expect(await visit.visitForBooking()).toEqual({ salesPortfolioToken: partner });
    expect(apiRequest.mock.calls[0][1].body).toEqual({ code, token: null, own: null, source: "whatsapp" });
  });
  it("counts a guest nobody sent for NoLSAF, and tells a stay once", async () => {
    const visit = await import("./visit");
    apiRequest.mockResolvedValue({ own: mine });
    await visit.noteEventOpened({ slug: "kili" }, null);
    expect(await visit.visitForBooking()).toEqual({ eventVisitToken: mine });
    await visit.noteStayOpened("lodge-1", null);
    expect(apiRequest.mock.calls.slice(1).map((c) => c[0])).toEqual(["/api/public/event-stays/stay-open"]);
  });
  it("never stops the page or the booking", async () => {
    const visit = await import("./visit");
    apiRequest.mockRejectedValue(new Error("offline"));
    await visit.noteEventOpened({ slug: "kili", by: code }, null);
    expect(await visit.visitForBooking()).toEqual({});
  });
  it("lets go of a partner after 30 days", async () => {
    const visit = await import("./visit");
    store.set("nolsaf.partnerVisit.v1", JSON.stringify({ token: partner, at: Date.now() - 31 * 86_400_000 }));
    expect(await visit.visitForBooking()).toEqual({});
  });
});
