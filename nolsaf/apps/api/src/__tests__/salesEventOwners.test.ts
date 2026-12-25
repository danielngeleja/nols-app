import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ db: {} as any }));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../lib/audit.js", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("../lib/notifications.js", () => ({ notifyUser: vi.fn(async () => undefined) }));
import { audit } from "../lib/audit.js";
import { notifyUser } from "../lib/notifications.js";
import { noteEventListing } from "../lib/salesEventOwners.js";

const TOKEN = "a".repeat(32), req: any = { user: { id: 6 } };
const visit = (partnerId: number, daysAgo = 1) => ({ id: 50, partnerId, firstOpenedAt: new Date(Date.now() - daysAgo * 86_400_000) });
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h.db, {
    salesPortfolioVisit: { findUnique: vi.fn(async () => visit(-4)) },
    salesEventOpen: { findFirst: vi.fn(async () => ({ eventId: 7 })) },
    salesEvent: { findFirst: vi.fn(async () => ({ id: 7, name: "Kili run", slug: "kili-run" })) },
    salesPartnerProfile: { findFirst: vi.fn(async () => ({ id: 3, userId: 90 })) },
    auditLog: { findFirst: vi.fn(async () => null) },
  });
});
const note = () => vi.mocked(audit).mock.calls[0]?.slice(1);

describe("an owner who lists alone after an event's owner page", () => {
  it("is counted for the event and the partner who sent them", async () => {
    await noteEventListing(req, TOKEN, 21);
    expect(h.db.salesPartnerProfile.findFirst.mock.calls[0][0].where).toMatchObject({ id: 3, status: "ACTIVE" });
    expect(note()).toEqual(["SALES_EVENT_OWNER", "SALES_EVENT", null, { propertyId: 21, ownerId: 6, partnerId: 3 }, 7]);
    expect(notifyUser).toHaveBeenCalledWith(90, "sales_event_owner_listed", { eventName: "Kili run", actionPath: "/sales/events/kili-run?part=owners" });
  });
  it("tells the partner once, not for every place", async () => {
    h.db.auditLog.findFirst.mockResolvedValue({ id: 1 });
    await noteEventListing(req, TOKEN, 22);
    expect(audit).toHaveBeenCalledTimes(1); expect(notifyUser).not.toHaveBeenCalled();
  });
  it("counts the event alone when nobody sent them, or they sent themselves", async () => {
    h.db.salesPortfolioVisit.findUnique.mockResolvedValueOnce(visit(-1));
    await noteEventListing(req, TOKEN, 21);
    expect(note()?.[3]).toEqual({ propertyId: 21, ownerId: 6 }); expect(h.db.salesPartnerProfile.findFirst).not.toHaveBeenCalled();
    vi.mocked(audit).mockClear(); h.db.salesPartnerProfile.findFirst.mockResolvedValue({ id: 3, userId: 6 });
    await noteEventListing(req, TOKEN, 21);
    expect(note()?.[3]).toEqual({ propertyId: 21, ownerId: 6 }); expect(notifyUser).not.toHaveBeenCalled();
  });
  it("ignores a guest's visit, an old one, a wrong token, and never fails the listing", async () => {
    h.db.salesPortfolioVisit.findUnique.mockResolvedValueOnce(visit(3)).mockResolvedValueOnce(visit(-4, 31)).mockRejectedValueOnce(new Error("down"));
    for (const token of [TOKEN, TOKEN, TOKEN, "x", undefined, { a: 1 }]) await expect(noteEventListing(req, token, 21)).resolves.toBeUndefined();
    expect(audit).not.toHaveBeenCalled();
  });
});

it("the listing route passes the owner page's token on, and saves the place", async () => {
  h.db.property = { create: vi.fn(async () => ({ id: 21, roomsSpec: [] })) };
  const { router } = await import("../routes/owner.properties.js");
  const create = (router as any).stack.find((l: any) => l.route?.path === "/" && l.route.methods.post).route.stack.at(-1).handle;
  const res: any = { status: vi.fn(() => res), json: vi.fn() };
  await create({ ...req, body: { title: "Meru View", type: "HOTEL", eventOwner: TOKEN } }, res);
  expect(res.status).toHaveBeenCalledWith(201); expect(res.json).toHaveBeenCalledWith({ id: 21 });
  expect(h.db.property.create.mock.calls[0][0].data).not.toHaveProperty("eventOwner");
  expect(note()?.[3]).toEqual({ propertyId: 21, ownerId: 6, partnerId: 3 });
}, 30_000);
