import { describe, expect, it, vi } from "vitest";
vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
vi.mock("../lib/notifications.js", () => ({ notifyAdmins: vi.fn(), notifyUser: vi.fn() }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_q: any, _s: any, next: any) => next() }));
import { submitSchema } from "../routes/public.visitRequests.js";

const full = { contactName: "Asha Mollel", contactPhone: "0754 210 936", contactEmail: "", propertyName: "Meru View", propertyType: "Lodge", estimatedRooms: 12, regionCode: "OTHER", location: "Usa River", interest: "NOT_SURE", message: "", owns: true, consent: true, website: "" };

describe("a visit request sent past the page", () => {
  it("is taken when it tells of a real property", () => expect(submitSchema.safeParse(full).success).toBe(true));
  it.each([["propertyType", ""], ["propertyName", "aaaa"], ["estimatedRooms", 0], ["estimatedRooms", null], ["estimatedRooms", ""], ["estimatedRooms", undefined], ["regionCode", ""], ["regionCode", undefined], ["location", "123"], ["contactName", "test"], ["owns", false], ["owns", undefined], ["consent", false]])("is refused when %s is %s, in words", (key, value) => {
    const out = submitSchema.safeParse({ ...full, [key]: value });
    expect(out.success).toBe(false);
    expect(out.error!.issues[0].message).toMatch(/\.$/);
    expect(out.error!.issues[0].message).not.toMatch(/Invalid|expected|Too/i);
  });
});
