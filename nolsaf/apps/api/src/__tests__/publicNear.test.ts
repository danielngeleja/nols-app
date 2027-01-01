import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ db: {} as any, rows: [] as any[], drives: vi.fn(), freeStays: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: h.db }));
vi.mock("../lib/redisRateLimitStore.js", () => ({ rateLimitWithRedis: () => (_q: any, _s: any, n: any) => n() }));
vi.mock("../lib/mapbox.js", () => ({ getRouteWithTraffic: (ask: any) => h.drives(ask) }));
vi.mock("../lib/stayAvailability.js", async (original) => ({ ...(await original<any>()), freeStays: h.freeStays }));

import near from "../routes/public.near.js";
import { knownPlaces } from "../lib/knownPlaces.js";
import { approximateCoordinates } from "../lib/propertyLocationPrivacy.js";

const app = express();
app.use("/near", near);
const UDSM = { lat: -6.78, lng: 39.2052 };
const flat = (bedrooms: number, price: number, code: string) => ({ code, bookingMode: "ENTIRE_UNIT", unitStyle: "UNIT", bedrooms: Array.from({ length: bedrooms }, () => ({})), pricePerNight: price });
const home = (id: number, type: string, kmNorth: number, more = {}) => ({
  id, type, title: `Stay ${id}`, nrmsBookingKey: "k".repeat(23) + id, latitude: UDSM.lat + kmNorth / 111.2, longitude: UDSM.lng, basePrice: 100_000, currency: "TZS",
  rentalMode: "NIGHTLY", services: {}, roomsSpec: [], photos: [], images: [], ward: "Sinza", district: "Ubungo", regionName: "Dar es Salaam", longStayListing: null, ...more,
});
const stays = (more = {}) => request(app).get("/near/stays").query({ ...UDSM, ...more });

beforeEach(() => {
  h.rows = [home(1, "HOTEL", 6), home(2, "APARTMENT", 2), home(3, "HOTEL", 20)];
  h.db.property = { findMany: vi.fn(async () => h.rows), findFirst: vi.fn(async ({ where }: any) => h.rows.find((row) => row.nrmsBookingKey === where.nrmsBookingKey) ?? null) };
  h.db.systemSetting = { findUnique: vi.fn(async () => ({ commissionPercent: 10 })) };
  h.drives.mockReset().mockResolvedValue({ routes: [{ distance: 6400, duration: 900, geometry: { coordinates: [[39.2, -6.7], [39.2052, -6.78]] } }] });
  h.freeStays.mockReset().mockImplementation(async (rows: any[]) => new Map(rows.filter((row) => row.id !== 1).map((row) => [row.id, { byRoomType: {} }])));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("stays near a place", () => {
  it("come nearest first, priced as the guest pays, and only the close ones", async () => {
    const { body } = await stays();
    expect(body.within).toBe(15);
    expect(body.stays.map((stay: any) => stay.title)).toEqual(["Stay 2", "Stay 1"]);
    expect(body.stays[1]).toMatchObject({ km: 6, approximate: false, total: 110_000, area: "Sinza, Ubungo" });
  });
  it("give a private home its shifted point and never its own", async () => {
    const { body } = await stays(), [stay] = body.stays, moved = approximateCoordinates(2, h.rows[1].latitude, UDSM.lng);
    expect(stay.approximate).toBe(true);
    expect(stay.at).toEqual([moved.longitude, moved.latitude]);
    expect(JSON.stringify(body)).not.toContain(String(h.rows[1].latitude));
  });
  it("look further out only when nothing is close", async () => {
    h.rows = [home(3, "HOTEL", 20), home(4, "HOTEL", 45)];
    const { body } = await stays();
    expect(body).toMatchObject({ within: 30, stays: [{ title: "Stay 3" }] });
  });
  it("match the size asked for, at that size's price", async () => {
    h.rows = [home(1, "APARTMENT", 1, { roomsSpec: [flat(1, 50_000, "A"), flat(2, 80_000, "B")] }), home(2, "APARTMENT", 1, { roomsSpec: [flat(4, 200_000, "C")] })];
    expect((await stays({ bedrooms: 2 })).body).toMatchObject({ otherSizes: 1, stays: [{ title: "Stay 1", total: 88_000 }] });
    expect((await stays({ bedrooms: 3 })).body.stays).toMatchObject([{ title: "Stay 2" }]);
  });
  it("by the month show the rent as it is listed, with no commission on it", async () => {
    h.rows = [home(1, "APARTMENT", 1, { roomsSpec: [flat(2, 0, "B")], longStayListing: { monthlyRent: 750_000, currency: "TZS", roomCode: null, addonRooms: [{ roomCode: "B" }] } })];
    expect((await stays({ stay: "month", bedrooms: 2 })).body.stays).toMatchObject([{ total: 750_000, currency: "TZS" }]);
    expect((await stays({ stay: "month", bedrooms: 1 })).body).toMatchObject({ stays: [], otherSizes: 1 });
    expect(h.db.property.findMany.mock.calls[0][0].where).toMatchObject({ status: "APPROVED", AND: [expect.anything()] });
  });
  it("leave out what is full on the nights already chosen", async () => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    expect((await stays({ checkIn: day(20), checkOut: day(22) })).body.stays.map((stay: any) => stay.title)).toEqual(["Stay 2"]);
  });
  it("are refused for a point outside Tanzania or words in place of numbers", async () => {
    expect((await stays({ lat: 51.5, lng: -0.1 })).status).toBe(400);
    expect((await stays({ lat: "1e1" })).status).toBe(400);
    expect((await stays({ bedrooms: "9" })).status).toBe(400);
    expect(h.db.property.findMany).not.toHaveBeenCalled();
  });
});

describe("the drive", () => {
  const drive = (id: number, to = UDSM) => request(app).get(`/near/stays/stay-${"k".repeat(23)}${id}/drive`).query(to);
  it("starts from the shifted point of a private home", async () => {
    expect((await drive(2)).body).toMatchObject({ km: 6.4, minutes: 15 });
    const moved = approximateCoordinates(2, h.rows[1].latitude, UDSM.lng);
    expect(h.drives.mock.calls[0][0].from).toEqual({ lng: moved.longitude, lat: moved.latitude });
  });
  it("is not given for a far point, an unknown stay, or a place abroad", async () => {
    expect((await drive(1, { lat: -3.3, lng: 37.3 })).status).toBe(404);
    expect((await drive(9)).status).toBe(404);
    expect((await drive(1, { lat: 48.8, lng: 2.3 })).status).toBe(404);
    expect(h.drives).not.toHaveBeenCalled();
  });
});

describe("places", () => {
  it("gives everything people come for at once, with the letters it goes by", async () => {
    const { places } = (await request(app).get("/near/places").query({ kind: "all" })).body;
    const letters = (name: string) => places.find((place: any) => place.name.startsWith(name))?.short;
    expect([letters("Julius Nyerere International Airport"), letters("University of Dar"), letters("Muhimbili"), letters("Aga Khan")]).toEqual(["DAR", "UDSM", "MNH", undefined]);
    expect(places.some((place: any) => place.kind === "area" || "also" in place)).toBe(false);
    expect(places.length).toBeGreaterThan(25);
  });
  it("are known by the names people use", () => {
    const first = (text: string) => knownPlaces(text)[0]?.name;
    expect(first("udsm")).toBe("University of Dar es Salaam");
    expect(first("University of Dar es Salaam")).toBe("University of Dar es Salaam");
    expect(first("KCMC hospital")).toBe("Kilimanjaro Christian Medical Centre");
    expect(first("mkapa stad")).toBe("Benjamin Mkapa Stadium");
    // A town is the town.
    expect(knownPlaces("Dodoma")).toEqual([]);
    expect(knownPlaces("dar es salaam")).toEqual([]);
  });
  it("from the map service follow ours, without repeats, regions or places abroad", async () => {
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "test");
    const feature = (name: string, type: string, at = [39.2, -6.8], area = "Dar es Salaam Region, Tanzania") => ({ geometry: { coordinates: at }, properties: { name, feature_type: type, place_formatted: area, poi_category: ["university"] } });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ features: [feature("University of Dar es Salaam", "poi"), feature("College of Education", "poi"), feature("Dar es Salaam", "region"), feature("Dar", "place", [2, 48])] }) })));
    const { body } = await request(app).get("/near/places").query({ q: "University of Dar es Salaam" });
    expect(body.places).toEqual([
      { name: "University of Dar es Salaam", area: "Dar es Salaam", kind: "university", at: [39.2052, -6.78], short: "UDSM" },
      { name: "College of Education", area: "Dar es Salaam", kind: "university", at: [39.2, -6.8] },
    ]);
  });
  it("with one name in two regions are both offered, the well-known one first", async () => {
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "test");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ features: [{ geometry: { coordinates: [38.9, -7.2] }, properties: { name: "Masaki", feature_type: "place", place_formatted: "Pwani, Tanzania" } }] }) })));
    expect((await request(app).get("/near/places").query({ q: "Masaki" })).body.places.map((place: any) => place.area)).toEqual(["Dar es Salaam", "Pwani"]);
  });
  it("we know are still found when the map service is down", async () => {
    vi.stubEnv("MAPBOX_ACCESS_TOKEN", "test");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect((await request(app).get("/near/places").query({ q: "Bugando" })).body.places).toHaveLength(1);
    expect((await request(app).get("/near/places").query({ q: "Mbagala" })).status).toBe(503);
  });
});
