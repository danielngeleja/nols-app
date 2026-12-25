import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ groupBooking: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(async () => 1) } }));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("../middleware/auth.js", async (load) => ({ ...(await load<object>()), requireAuth: (req: any, _s: unknown, next: () => void) => { req.user = { id: 5, role: "OWNER" }; next(); }, requireRole: () => (_q: unknown, _s: unknown, next: () => void) => next() }));

import router from "../routes/owner.groupStays.js";
import { firstNameOf } from "../lib/groupStayContacts.js";

const app = express().use(router);
const passengers = [{ id: 1, firstName: "Pili", lastName: "Mfano", phone: "0711222333" }, { id: 2, firstName: "Tatu", lastName: "Mfano", phone: null }];
const stay = (depositPaid: boolean) => ({
  id: 91, headcount: 2, depositPaid, user: { id: 8, name: "Asha Mfano", email: "asha@example.test", phone: "0712345678" }, roster: passengers, passengers,
  arrangementNotes: "Two buses. Call 0712345678", pickupLocation: "Airport, asha@example.test",
  messages: [{ id: 1, senderRole: "CUSTOMER", senderName: "asha@example.test", body: "My number is 0712 345 678, arriving at 6" }, { id: 2, senderRole: "OWNER", senderName: "Owner", body: "Welcome" }],
});
const SECRET = /0712|345678|0711222333|asha@|Mfano|Pili/;
const all = async () => [await request(app).get("/"), await request(app).get("/91"), await request(app).get("/91/roster")].map((res) => { expect(res.status).toBe(200); return res; });

describe("the guest's contacts for the chosen owner", () => {
  beforeEach(() => vi.clearAllMocks());
  const given = (paid: boolean) => { db.groupBooking.findMany.mockResolvedValue([stay(paid)]); db.groupBooking.findFirst.mockResolvedValue(stay(paid)); };
  it("stay closed until the guest has paid, also inside notes and messages", async () => {
    given(false);
    const [list, one, roster] = await all();
    for (const res of [list, one, roster]) { expect(JSON.stringify(res.body)).not.toMatch(SECRET); }
    expect(one.body).toMatchObject({ contactsOpen: false, passengerCount: 2, passengers: [], user: { name: "Asha", email: null, phone: null } });
    expect(one.body.arrangementNotes).toContain("Two buses");
    expect(one.body.messages[0].senderName).toBe("Asha");
    expect(one.body.messages[1]).toMatchObject({ senderName: "Owner", body: "Welcome" });
  });
  it("open as soon as the payment is in", async () => {
    given(true);
    const [list, one, roster] = await all();
    expect(list.body.items[0].user.phone).toBe("0712345678");
    expect(one.body).toMatchObject({ contactsOpen: true, passengers, user: stay(true).user, arrangementNotes: stay(true).arrangementNotes });
    expect(roster.body.members).toHaveLength(2);
  });
  it("asks the database for the payment and never for internal notes", async () => {
    given(false); await all();
    expect(db.groupBooking.findMany.mock.calls[0][0].select.depositPaid).toBe(true);
    for (const [query] of db.groupBooking.findFirst.mock.calls) expect(query.select.depositPaid).toBe(true);
    expect(db.groupBooking.findFirst.mock.calls[0][0].select.messages.where).toEqual({ isInternal: false });
  });
  it("never uses an email address or a number as a name", () => {
    expect([firstNameOf("asha@example.test"), firstNameOf("0712345678"), firstNameOf(null), firstNameOf(" Asha M ")]).toEqual([null, null, null, "Asha"]);
  });
});
