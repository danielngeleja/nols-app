import { describe, expect, it, vi } from "vitest";
vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));
process.env.PUBLIC_LINK_SECRET ||= "test-secret-for-home-requests-0123456789";
import { demandStage, gatherAreas, homeDemand, remindTeam } from "../lib/salesHomeDemand.js";
import { readAsk } from "../lib/salesHomeRequests.js";

const at = (hour: number) => new Date(Date.UTC(2026, 11, 30, hour));
const text = (near: string, point: string | null, stay = "4 months from 2 February 2027") => [`Find a home for me`, `Near: ${near}`, `Stay: ${stay}`, point && `Point: ${point}`].filter(Boolean).join("\n");
const IFM = "-6.81380, 39.29360", POSTA = "-6.81700, 39.28800", MOSHI = "-3.32600, 37.32500";

describe("homes in demand", () => {
  it("says whose turn it is", () => {
    const stage = (more: object) => demandStage({ askedAt: at(1), trip: null, ended: false, homeAt: null, repliedAt: null, wroteAt: at(1), ...more });
    const trip = (name: any) => ({ stage: name, at: at(5) });
    expect(stage({})).toBe("NEW");
    // A greeting is not a home.
    expect(stage({ repliedAt: at(2) })).toBe("NEW");
    expect(stage({ homeAt: at(0), repliedAt: at(0) })).toBe("NEW");
    expect(stage({ homeAt: at(2), repliedAt: at(2) })).toBe("TOLD");
    expect(stage({ homeAt: at(2), repliedAt: at(2), wroteAt: at(3) })).toBe("TELL");
    expect(stage({ homeAt: at(2), repliedAt: at(4), wroteAt: at(3) })).toBe("TOLD");
    expect(stage({ homeAt: at(2), booked: true, ended: true })).toBe("BOOKED");
    expect(stage({ trip: trip("GIVEN") })).toBe("LOOKING");
    expect(stage({ trip: trip("FOUND"), homeAt: at(4), repliedAt: at(6) })).toBe("TELL");
    expect(stage({ trip: trip("NONE"), homeAt: at(6), repliedAt: at(6) })).toBe("TOLD");
    expect(stage({ trip: trip("FOUND"), ended: true })).toBe("ENDED");
  });
  it("gathers neighbours, counts people once, and puts the widest gap first", () => {
    const asked = (userId: number, near: string, point: string | null, open = true) => ({ userId, ask: readAsk(text(near, point))!, open });
    const all = [asked(1, "IFM, Dar es Salaam", IFM), asked(1, "IFM, Dar es Salaam", IFM, false), asked(2, "Posta, Dar es Salaam", POSTA), asked(3, "KCMC, Moshi", MOSHI), asked(4, "Somewhere", null)];
    const near = { latitude: -6.82, longitude: 39.29 };
    const { areas, of } = gatherAreas(all, [{ ...near, monthly: true, nightly: false }, { ...near, monthly: false, nightly: true }, { ...near, latitude: -7.5, monthly: true, nightly: true }]);
    expect(areas.map(({ name, people, open, places }) => [name, people, open, places])).toEqual([["IFM", 2, 2, 1], ["KCMC", 1, 1, 0], ["Somewhere", 1, 1, null]]);
    expect(of.get(all[2])).toBe(areas[0].key);
  });
  const shop = (more: any = {}) => {
    const message = (id: number, conversationId: number, near: string, point: string) => ({ id, conversationId, content: text(near, point), createdAt: at(id) });
    const chat = (id: number, userId: number | null, more = {}) => ({ id, userId, status: "AWAITING_AGENT", resolvedAt: null, assignedToId: null, user: { fullName: `Visitor ${id}` }, ...more });
    const db = {
      chatbotMessage: { findMany: async ({ where }: any) => where.role === "agent" ? (more.replies ?? []) : [message(5, 3, "KCMC, Moshi", MOSHI), message(4, 9, "IFM", IFM), message(3, 2, "Posta, Dar es Salaam", POSTA), message(2, 1, "IFM, Dar es Salaam", IFM), message(1, 1, "KCMC, Moshi", MOSHI)], groupBy: async () => [{ conversationId: 2, role: "agent", _max: { createdAt: at(8) } }] },
      chatbotConversation: { findMany: async () => [chat(1, 11), chat(2, 12, { assignedToId: 50 }), chat(3, 13, { status: "RESOLVED" }), chat(9, null)] },
      auditLog: { findMany: async () => [{ action: "HOME_REQUEST_GIVEN", entityId: 2, afterJson: { chatId: 1, partnerId: 7 }, createdAt: at(6) }] },
      salesRegion: { findMany: async () => [{ id: 1, name: "Dar es Salaam", areas: ["dar es salaam"], leadPartnerId: 7 }] },
      salesPartnerProfile: { findMany: async () => [{ id: 7, agentCode: "SP-7", user: { fullName: "Neema Mushi", name: null } }] },
      property: { findMany: async ({ where }: any) => (where.nrmsBookingKey ? [{ id: 1, title: "Posta Rooms", nrmsBookingKey: "ckposta" }] : where.AND ? [{ id: 1 }] : [{ id: 1, latitude: "-6.82", longitude: "39.29", rentalMode: "LONG_STAY" }]) },
      user: { findMany: async () => [{ id: 50, fullName: "Our Agent", name: null }] },
      booking: { findMany: async () => more.nights ?? [] }, tenancy: { findMany: async () => more.months ?? [] },
      notification: { findFirst: async ({ where }: any) => (more.told ?? []).find((key: string) => key === where.AND[1].meta.equals) ?? null },
    };
    return db;
  };
  const sent = [{ conversationId: 2, content: "See @[Posta Rooms](property:posta-rooms-ckposta)", createdAt: at(8) }];
  it("lists open searches oldest first with who has each, and leaves out visitors who have not joined", async () => {
    const db = shop({ replies: sent });
    const { counts, items, areas } = await homeDemand(db, at(12));
    expect(counts).toEqual({ NEW: 0, LOOKING: 1, TELL: 0, TOLD: 1, BOOKED: 0, ENDED: 2 });
    expect(items.map(({ chatId, stage, partner, team }) => [chatId, stage, partner?.name ?? null, team])).toEqual([[1, "LOOKING", "Neema Mushi", null], [2, "TOLD", null, "Our Agent"], [3, "ENDED", null, null], [1, "ENDED", null, null]]);
    expect(areas.map(({ name, people, places, lead }) => [name, people, places, lead])).toEqual([["KCMC", 2, 0, null], ["Posta", 2, 1, "Neema Mushi"]]);
  });
  it("knows when they booked what we sent, and not a stay from before or of someone else", async () => {
    const stage = async (more: any) => (await homeDemand(shop({ replies: sent, ...more }), at(12))).items.find(({ chatId }) => chatId === 2)!.stage;
    expect(await stage({ nights: [{ userId: 12, propertyId: 1, createdAt: at(9) }] })).toBe("BOOKED");
    expect(await stage({ months: [{ tenantId: 12, propertyId: 1, createdAt: at(9) }] })).toBe("BOOKED");
    expect(await stage({ nights: [{ userId: 12, propertyId: 1, createdAt: at(7) }, { userId: 11, propertyId: 1, createdAt: at(9) }] })).toBe("TOLD");
  });
  it("reminds us of a visitor nobody looks for, by day and once in half a day", async () => {
    const told: any[] = [], tell = async (...all: any[]) => { told.push(all); }, morning = at(12 + 18);
    expect(await remindTeam(shop(), tell, at(23))).toBe(0);
    expect(await remindTeam(shop(), tell, at(6))).toBe(0);
    expect(await remindTeam(shop(), tell, morning)).toBe(1);
    expect(told).toEqual([["sales_home_waiting", expect.objectContaining({ count: 1, place: "Posta, Dar es Salaam", waited: "1 day", href: "/admin/sales/home-requests", homeKey: "2026-12-31:am" })]]);
    expect(await remindTeam(shop({ told: ["2026-12-31:am"] }), tell, morning)).toBe(0);
    expect(await remindTeam(shop({ replies: sent }), tell, morning)).toBe(0);
  });
});
