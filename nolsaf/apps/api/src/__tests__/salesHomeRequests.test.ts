import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.PUBLIC_LINK_SECRET ||= "test-secret-for-home-requests-0123456789";
process.env.JWT_SECRET ||= "test-secret-for-home-requests-0123456789";
const h = vi.hoisted(() => ({ partnerId: 1, log: [] as any[], chat: {} as any, asked: "", told: [] as any[], replies: [] as any[], full: [] as number[], admins: [] as any[], clock: 0, nights: [] as any[], mail: vi.fn(async (..._a: any[]) => undefined), signed: "2026-01-01" }));
vi.mock("@nolsaf/prisma", () => {
  const contract = [{ status: "ACTIVE", startsAt: new Date("2026-01-01"), expiresAt: new Date("2030-01-01") }];
  const partner = (id: number, fullName: string, regionId: number | null, more = {}) => ({ id, userId: id * 10, regionId, salesLines: "STAYS,LONG_STAY", status: "ACTIVE", user: { fullName, name: null, suspendedAt: null, isDisabled: false }, contracts: contract, ...more });
  const partners = [partner(1, "Neema Mushi", 1), partner(2, "Juma Ally", 2), partner(3, "Tours Only", 1, { salesLines: "TOURS" }), partner(4, "Old Contract", 1, { contracts: [] }), partner(5, "Far But Has A Place", 2)];
  const place = (id: number, latitude: number) => ({ id, title: `Home ${id}`, nrmsBookingKey: `ckaaaaaaaaaaaaaaaaaaaaa${id}`, latitude, longitude: 39.29, type: "House", currency: "TZS", photos: ["https://res.cloudinary.com/x/image/upload/a.jpg"], images: [], roomsSpec: null, totalBedrooms: 2, rentalMode: "LONG_STAY", longStayListing: { monthlyRent: 900000, currency: "TZS", roomCode: null, addonRooms: null }, ward: "Kivukoni", district: "Ilala", regionName: "Dar es Salaam" });
  const places = [place(51, -6.82), place(52, -6.9), place(53, -8.9)];
  return { prisma: {
    chatbotConversation: { findUnique: vi.fn(async () => h.chat), findMany: vi.fn(async () => [h.chat]), updateMany: vi.fn(async ({ where, data }: any) => { if (where.status.in.includes(h.chat.status)) Object.assign(h.chat, data); return { count: 1 }; }) },
    chatbotMessage: { findFirst: vi.fn(async ({ where }: any) => (where.role === "agent" ? h.replies.find((r) => r.createdAt >= where.createdAt.gte) ?? null : h.asked ? { id: 900, content: h.asked, createdAt: new Date("2026-12-31T07:00:00Z") } : null)), findMany: vi.fn(async ({ where }: any) => (where.role === "agent" ? h.replies : [{ id: 900, conversationId: 7, content: h.asked }])) },
    booking: { findMany: vi.fn(async () => h.nights) }, tenancy: { findMany: vi.fn(async () => []) },
    user: { findUnique: vi.fn(async ({ where }: any) => ({ email: `partner${where.id}@example.test`, fullName: "Neema Mushi", name: null })) },
    systemSetting: { findUnique: vi.fn(async () => ({ commissionPercent: 10 })) },
    notification: { findFirst: vi.fn(async ({ where }: any) => [...h.told, ...h.admins.map((all) => [null, ...all])].find(([id, kind, data]) => id === where.userId && kind === where.AND[0].meta.equals && data.homeKey === where.AND[1].meta.equals) ?? null) },
    auditLog: {
      findMany: vi.fn(async ({ where }: any) => h.log.filter((row) => where.action.in.includes(row.action) && (!where.entityId || where.entityId.in.includes(row.entityId))).reverse()),
      create: vi.fn(async ({ data }: any) => { h.log.push({ ...data, createdAt: new Date(Date.parse("2026-12-31T08:00:00Z") + ++h.clock * 60_000) }); }),
    },
    salesPartnerProfile: { findMany: vi.fn(async () => partners), findUnique: vi.fn(async ({ where }: any) => partners.find((p) => p.id === where.id)) },
    salesRegion: { findMany: vi.fn(async () => [{ id: 1, name: "Dar es Salaam", areas: ["dar es salaam"], leadPartnerId: 1 }, { id: 2, name: "Arusha", areas: ["arusha"], leadPartnerId: null }]) },
    property: { findMany: vi.fn(async ({ where }: any) => (where.id ? places.filter((p) => where.id.in.includes(p.id)) : places)) },
    propertySalesAttribution: { findMany: vi.fn(async ({ where }: any) => [{ propertyId: 51, salesPartnerId: 1, createdAt: new Date(h.signed) }, { propertyId: 52, salesPartnerId: 5 }, { propertyId: 53, salesPartnerId: 1 }].filter((one) => where.salesPartnerId.in.includes(one.salesPartnerId) && where.propertyId.in.includes(one.propertyId))) },
  } };
});
vi.mock("../lib/notifications", () => ({ notifyUser: vi.fn(async (...all: any[]) => { h.told.push(all); }), notifyAdmins: vi.fn(async (...all: any[]) => { h.admins.push(all); }), publishUserNotification: vi.fn() }));
vi.mock("../lib/mailer.js", () => ({ sendMail: h.mail }));
vi.mock("../lib/operatorSupport.js", () => ({ operatorSupportContext: vi.fn(), changeOperatorSupport: vi.fn(async () => null) }));
vi.mock("../middleware/auth", async (original) => ({ ...(await original<any>()), requireAuth: (_q: any, _s: any, n: any) => n(), requireRole: () => (_q: any, _s: any, n: any) => n(), blockImpersonated: (_q: any, _s: any, n: any) => n() }));
vi.mock("../middleware/salesWorkspace.js", () => ({ requireWorkspaceAccess: () => (_q: any, _s: any, n: any) => n(), requireActivePartnerContract: (_q: any, _s: any, n: any) => n(), partnerIdFor: () => h.partnerId }));

import { prisma } from "@nolsaf/prisma";
import admin from "../routes/admin.chatbot";
import partnerRoutes from "../routes/sales.homeRequests";
import { chaseHomes, readAsk, withoutContacts, knownNear, replyBy } from "../lib/salesHomeRequests.js";

const app = express();
app.use(express.json(), (req: any, _res, next) => { req.user = { id: 99, role: "ADMIN" }; next(); });
app.use("/admin", admin); app.use("/sales", partnerRoutes);
const ASK = ["Find a home for me", "Near: Institute of Finance Management, Dar es Salaam", "Kind: Apartment", "Bedrooms: 2", "Stay: 4 months from 2 February 2027", "Budget: Up to TSh 800,000 a month", "Point: -6.81380, 39.29360", "Note: Call me on 0712 345 678 or asha@example.test"].join("\n");
const people = async () => (await request(app).get("/admin/conversations/7/home-partners")).body.partners as any[];
const give = (partner: string, ask?: string) => request(app).post("/admin/conversations/7/home-partner").send({ partner, ask });
const mine = async () => (await request(app).get("/sales/home-requests")).body.items as any[];

beforeEach(() => { h.partnerId = 1; h.log = []; h.told = []; h.replies = []; h.full = []; h.admins = []; h.nights = []; h.mail.mockClear(); h.asked = ASK; h.chat = { id: 7, userId: 70, status: "AWAITING_AGENT", resolvedAt: null }; });

describe("a home request given to a sales partner", () => {
  it("offers only partners who may take it, the best placed first", async () => {
    const all = await people();
    expect(all.map((p) => p.name)).toEqual(["Neema Mushi", "Far But Has A Place", "Juma Ally"]);
    expect(all[0]).toMatchObject({ near: true, leads: true, places: 1, busy: 0 });
    expect(JSON.stringify(all)).not.toMatch(/"id"|userId/);
  });
  it("reaches the partner without the visitor's contacts or name", async () => {
    const [neema] = await people();
    expect((await give(neema.ref, "Ask near the ferry too")).body).toEqual({ success: true, name: "Neema Mushi" });
    expect(h.told[0].slice(0, 2)).toEqual([10, "sales_home_request"]);
    await vi.waitFor(() => expect(h.mail).toHaveBeenCalledTimes(1));
    expect(h.mail.mock.calls[0][0]).toBe("partner10@example.test");
    expect(h.mail.mock.calls[0][2]).toContain("/sales/home-requests?open=hr_");
    expect(h.mail.mock.calls[0].join(" ")).not.toMatch(/0712|asha/i);
    const [home] = await mine();
    expect(home).toMatchObject({ stage: "GIVEN", ended: false, note: "Ask near the ferry too" });
    expect(Date.parse(home.replyBy) - Date.parse(home.givenAt)).toBe(24 * 3_600_000);
    expect(home.close).toEqual({ name: "Institute of Finance Management", area: "Dar es Salaam", km: 0 });
    expect(home.text).toContain("Budget: Up to TSh 800,000 a month");
    expect(home.text).toContain("Point: -6.81380, 39.29360");
    expect(JSON.stringify(home)).not.toMatch(/0712|asha|userId|chatId|"id"/i);
    expect(h.told[0][2].actionPath).toBe(`/sales/home-requests?open=${home.ref}`);
    expect((await give(neema.ref)).status).toBe(409);
  });
  it("comes back with a place of their own, and the chat returns to the team", async () => {
    const [neema] = await people(); await give(neema.ref);
    const [{ ref }] = await mine(), { body } = await request(app).get(`/sales/home-requests/${ref}`);
    expect(body.near).toHaveLength(1);
    // Two bedrooms as asked, but a house, and dearer than they can pay.
    expect(body.near[0]).toMatchObject({ price: 900000, currency: "TZS", misses: ["kind", "budget"], image: expect.stringContaining("cloudinary") });
    expect(body.near[0]).not.toHaveProperty("id");
    const answer = (more: object) => request(app).post(`/sales/home-requests/${ref}/answer`).send(more);
    for (const bad of [{ stage: "FOUND" }, { stage: "NONE", places: [body.near[0].ref] }, { stage: "GIVEN" }, { stage: "FOUND", places: ["pp_xxxxxxxxxxxxxxxxxxxxxx", "a", "b", "c"] }]) expect((await answer(bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await answer({ stage: "FOUND", places: ["pp_AAAAAAAAAAAAAAAAAAAAAA"] })).status).toBe(409);
    await answer({ stage: "LOOKING" });
    expect(h.admins).toHaveLength(0);
    await answer({ stage: "LOOKING", said: "Would two rooms do?" });
    expect(h.admins.pop()).toEqual(["sales_home_word", expect.objectContaining({ said: "Would two rooms do?" })]);
    // One of us is writing there now: the chat stays with them.
    h.chat.status = "AGENT_ACTIVE"; h.replies = [{ conversationId: 7, content: "One moment", createdAt: new Date() }];
    await answer({ stage: "NONE" });
    expect(h.chat.status).toBe("AGENT_ACTIVE");
    h.admins = []; h.replies = [];
    expect((await answer({ stage: "FOUND", places: [body.near[0].ref], said: "Free from February" })).body.stage).toBe("FOUND");
    expect(h.chat).toMatchObject({ status: "AWAITING_AGENT", needsFollowUp: true });
    expect(h.admins[0]).toEqual(["sales_home_answered", { found: 1, place: "Institute of Finance Management, Dar es Salaam", href: "/admin/agents/ai?conversation=7" }]);
  });
  it("tells the partner when their place reached the visitor, once, and when it ends", async () => {
    const [neema] = await people(); await give(neema.ref);
    const [{ ref }] = await mine(), { body } = await request(app).get(`/sales/home-requests/${ref}`);
    await request(app).post(`/sales/home-requests/${ref}/answer`).send({ stage: "FOUND", places: [body.near[0].ref] });
    expect((await mine())[0].sharedAt).toBeNull();
    const { tellHomePartner } = await import("../lib/salesHomeRequests.js"), kinds = () => h.told.map(([, kind]) => kind);
    h.replies = [{ conversationId: 7, content: "See @[Other](property:other-ckzzzzzzzzzzzzzzzzzzzzz9)", createdAt: new Date("2027-01-01") }];
    await tellHomePartner(prisma, 7, "shared");
    expect(kinds()).toEqual(["sales_home_request"]);
    h.replies.push({ conversationId: 7, content: `See @[Home 51](property:${body.near[0].slug})`, createdAt: new Date("2027-01-02") });
    await tellHomePartner(prisma, 7, "shared"); await tellHomePartner(prisma, 7, "shared"); await tellHomePartner(prisma, 7, "ended");
    expect(kinds()).toEqual(["sales_home_request", "sales_home_shared"]);
    expect((await mine())[0]).toMatchObject({ sharedAt: expect.any(String), bookedAt: null, ended: false });
    // They booked it: the partner hears once, by email too, and the search is over.
    h.nights = [{ userId: 70, propertyId: 51, createdAt: new Date("2027-01-03") }];
    expect((await mine())[0]).toMatchObject({ bookedAt: expect.any(String), ended: true });
    const noon = new Date("2027-01-04T09:00:00Z"), quiet = async () => {};
    expect(await chaseHomes(prisma, quiet, noon)).toBe(1); expect(await chaseHomes(prisma, quiet, noon)).toBe(0);
    expect(h.told.at(-1)).toEqual([10, "sales_home_booked", expect.objectContaining({ title: "Home 51" })]);
    expect(h.mail.mock.calls.at(-1)![1]).toBe("Home 51 was booked");
  });
  it("waits a day for the first answer, three for the next, and never past the arrival", () => {
    const at = new Date("2027-01-01T06:00:00Z"), by = (stage: any, stay: string) => replyBy({ stage, at }, { text: `Find a home for me\nStay: ${stay}` })?.toISOString() ?? null;
    expect(by("GIVEN", "3 nights from 29 January 2027")).toBe("2027-01-02T06:00:00.000Z");
    expect(by("LOOKING", "6 months, date not decided")).toBe("2027-01-04T06:00:00.000Z");
    expect(by("LOOKING", "3 nights from 3 January 2027")).toBe("2027-01-02T21:00:00.000Z");
    expect(by("GIVEN", "3 nights from 1 January 2027")).toBe("2027-01-02T06:00:00.000Z");
    expect(by("FOUND", "3 nights")).toBeNull();
    expect(knownNear({ latitude: -6.76, longitude: 39.255 })).toMatchObject({ name: "Mikocheni", km: 0.4 });
  });
  it("chases a quiet search once, by day, and says when a new place can be offered", async () => {
    const [neema] = await people(); await give(neema.ref);
    const given = h.log[0].createdAt.getTime(), tell = async (...all: any[]) => { h.admins.push(all); }, chase = (hours: number) => chaseHomes(prisma, tell, new Date(given + hours * 3_600_000));
    expect(await chase(2)).toBe(0); expect(await chase(38)).toBe(0);
    expect(await chase(25)).toBe(1); expect(await chase(26)).toBe(0);
    expect(h.told.at(-1)[1]).toBe("sales_home_reminder");
    expect(h.mail.mock.calls.at(-1)![1]).toMatch(/^Still waiting/);
    expect(await chase(73)).toBe(1); expect(await chase(74)).toBe(0);
    expect(h.admins[0]).toEqual(["sales_home_quiet", expect.objectContaining({ name: "Neema Mushi" })]);
    h.signed = "2027-01-02"; expect(await chase(75)).toBe(1); expect(await chase(76)).toBe(0);
    expect(h.told.at(-1)[1]).toBe("sales_home_place_live");
    h.signed = "2026-01-01";
  });
  it("leaves the first partner when another takes it, and nobody else can open it", async () => {
    const [neema, , juma] = await people(); await give(neema.ref);
    const [{ ref }] = await mine();
    h.partnerId = 2;
    expect((await request(app).get(`/sales/home-requests/${ref}`)).status).toBe(404);
    expect((await request(app).post(`/sales/home-requests/${ref}/answer`).send({ stage: "NONE" })).status).toBe(404);
    await give(juma.ref);
    expect(h.told.map(([id, kind]) => [id, kind])).toEqual([[10, "sales_home_request"], [20, "sales_home_request"], [10, "sales_home_request_moved"]]);
    expect(await mine()).toHaveLength(1);
    h.partnerId = 1;
    expect(await mine()).toHaveLength(0);
  });
  it("is not given without an account, a request or an open chat, and an ended one takes no answer", async () => {
    const [neema] = await people(); await give(neema.ref);
    const [{ ref }] = await mine();
    h.chat.status = "RESOLVED";
    expect((await mine())[0].ended).toBe(true);
    expect((await request(app).post(`/sales/home-requests/${ref}/answer`).send({ stage: "NONE" })).status).toBe(409);
    expect((await give(neema.ref)).status).toBe(409);
    h.chat = { ...h.chat, status: "BOT", userId: null };
    expect((await give(neema.ref)).status).toBe(409);
    h.chat = { ...h.chat, userId: 70 }; h.asked = "";
    expect((await give(neema.ref)).status).toBe(409);
  });
  it("hides contacts and keeps money, sizes and the point", () => {
    expect(withoutContacts("+255 712-345-678, wa.me? https://wa.me/255712345678 or a.b@c.co.tz")).toBe("(hidden), wa.me? (hidden) or (hidden)");
    expect(withoutContacts("2 bedrooms, 800,000 a month, 12 km")).toBe("2 bedrooms, 800,000 a month, 12 km");
    expect(readAsk("Find a home for me\nNear: Mbagala\nStay: 3 nights")).toMatchObject({ monthly: false, point: null });
    expect(readAsk("Hello")).toBeNull();
  });
});
