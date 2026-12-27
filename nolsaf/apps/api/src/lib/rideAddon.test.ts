import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  transportBooking: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
  paymentEvent: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  booking: { findUnique: vi.fn(), findMany: vi.fn() },
}));
const now = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
vi.mock("./rideNow.js", () => ({ startPaidRidesNow: now.start }));
vi.mock("./serviceAvailability.js", () => ({ getTransportAvailability: async () => ({ enabled: true, reason: null }) }));
vi.mock("../middleware/auth.js", () => ({ requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 5 }; next(); } }));
vi.mock("../middleware/rateLimit.js", () => ({ limitTransportBooking: (_req: any, _res: any, next: any) => next() }));

import rides from "../routes/customer.rides.js";
import { addedRideSchema, payableRide, planAddedRide, rideOfPayment, settleRidePayment, settleStrandedRides } from "./rideAddon.js";
import { calculateDistance, rideFareAt } from "./rideFare.js";

const REF = "RDE-0123456789abcdef";
const at = new Date("2026-12-28T08:00:00Z"); // 11:00 in Tanzania
const stay = { status: "CONFIRMED", checkIn: new Date("2026-12-28T00:00:00Z"), checkOut: new Date("2026-12-31T00:00:00Z"), property: { latitude: "-6.8", longitude: "39.28" } };
const ask = { booking: "9", transportPickupMode: "current" as const, transportVehicleType: "CAR" as const, transportOriginLat: -6.87, transportOriginLng: 39.2, transportOriginAddress: "Airport" };
const landing = (arrivalTime: string) => addedRideSchema.parse({ ...ask, transportPickupMode: "arrival", arrivalType: "FLIGHT", pickupLocation: "Terminal 3 exit", arrivalTime });
const ride = { id: 7, amount: "12000", status: "PAYMENT_PENDING", paymentStatus: "UNPAID", paymentRef: "ADDRIDE:9" };

beforeEach(() => { vi.resetAllMocks(); });

describe("planning a ride for a booked stay", () => {
  it("costs what the same ride costs at booking, busy hours too", () => {
    const km = calculateDistance({ latitude: -6.87, longitude: 39.2 }, { latitude: -6.8, longitude: 39.28 });
    expect(planAddedRide(stay, ask, at).amount).toBe(rideFareAt(km, "CAR", at));
    const rush = planAddedRide(stay, landing("2026-12-28T14:30:00Z"), at).amount; // 17:30, a Monday
    expect(rush).toBeGreaterThan(planAddedRide(stay, ask, at).amount);
  });

  it("refuses unpaid stays, wrong days, places too far and stays without a spot", () => {
    expect(() => planAddedRide({ ...stay, status: "NEW" }, ask, at)).toThrow(/paid/);
    expect(() => planAddedRide({ ...stay, status: "CANCELED" }, ask, at)).toThrow();
    expect(() => planAddedRide(stay, ask, new Date("2026-12-27T08:00:00Z"))).toThrow(/check-in day/);
    expect(() => planAddedRide(stay, landing("2027-01-09T08:00:00Z"), at)).toThrow(/after your stay/);
    expect(() => planAddedRide(stay, landing("2026-12-28T08:05:00Z"), at)).toThrow(/later time/);
    expect(() => planAddedRide(stay, { ...ask, transportOriginLat: -3.4 }, at)).toThrow(/too far/);
    expect(() => planAddedRide({ ...stay, property: { latitude: null, longitude: null } }, ask, at)).toThrow(/map/);
  });

  it("needs the place, the time and where to meet for an arrival", () => {
    expect(addedRideSchema.safeParse({ ...ask, transportPickupMode: "arrival" }).success).toBe(false);
  });
});

describe("paying for it", () => {
  it("only while the ride still makes sense", () => {
    const base = { ...ride, arrivalType: null, scheduledDate: at, updatedAt: at };
    expect(payableRide(base, at)).toBe(12000);
    expect(() => payableRide({ ...base, paymentStatus: "PAID" }, at)).toThrow(/already paid/);
    expect(() => payableRide({ ...base, paymentRef: "BOOKING:9" }, at)).toThrow(/together with your stay/);
    expect(() => payableRide(base, new Date(at.getTime() + 31 * 60_000))).toThrow(/Choose the ride again/);
    expect(() => payableRide({ ...base, arrivalType: "FLIGHT" }, at)).toThrow(/Choose the ride again/);
  });

  it("finds the ride by our reference, also when the provider names only its own number", async () => {
    db.paymentEvent.findUnique.mockResolvedValue({ amount: "12000", payload: { rideId: 7 } });
    db.transportBooking.findUnique.mockResolvedValue(ride);
    expect(await rideOfPayment(REF)).toMatchObject({ id: 7, paymentRef: REF, expected: 12000 });
    expect(await rideOfPayment(null, { rideId: 7, paymentRef: REF })).toMatchObject({ id: 7 });
    db.paymentEvent.findUnique.mockClear();
    expect(await rideOfPayment("INV-7-1")).toBeNull();
    expect(await rideOfPayment(null, { rideId: 7 })).toBeNull();
    expect(db.paymentEvent.findUnique).not.toHaveBeenCalled();
  });

  it("hands the ride to drivers once it is paid", async () => {
    db.transportBooking.findUnique.mockResolvedValue(ride);
    db.transportBooking.updateMany.mockResolvedValue({ count: 1 });
    expect(await settleRidePayment({ rideId: 7, paymentRef: REF, amount: 12000, method: "Mpesa" })).toEqual({ ok: true, first: true });
    expect(db.transportBooking.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 7, status: "PAYMENT_PENDING", amount: "12000" }, data: { status: "PENDING_ASSIGNMENT", paymentStatus: "PAID", paymentRef: REF } });
    expect(now.start).toHaveBeenCalledWith([7]);
  });

  it("changes nothing for a wrong amount, a second payment or a closed ride", async () => {
    const pay = (amount = 12000) => settleRidePayment({ rideId: 7, paymentRef: REF, amount, method: "Mpesa" });
    db.transportBooking.findUnique.mockResolvedValue(ride);
    expect(await pay(5000)).toEqual({ ok: false, expected: 12000 });
    db.transportBooking.findUnique.mockResolvedValue({ ...ride, status: "PENDING_ASSIGNMENT", paymentStatus: "PAID", paymentRef: "RDE-ffffffffffffffff" });
    expect(await pay()).toEqual({ ok: false, expected: 0 });
    db.transportBooking.findUnique.mockResolvedValue({ ...ride, status: "CANCELED" });
    expect(await pay()).toEqual({ ok: false, expected: 0 });
    expect(db.transportBooking.updateMany).not.toHaveBeenCalled();
    db.transportBooking.findUnique.mockResolvedValue({ ...ride, status: "PENDING_ASSIGNMENT", paymentStatus: "PAID", paymentRef: REF });
    expect(await pay()).toEqual({ ok: true, first: false });
  });

  it("finishes a payment the ride never heard of, but trusts only checked ones", async () => {
    const event = (id: number, payload: object) => ({ id, provider: "AZAMPAY", amount: "12000", payload: { rideId: 7, paymentRef: REF, webhookVerified: true, ...payload } });
    db.paymentEvent.findMany.mockResolvedValue([event(1, {}), event(2, { webhookVerified: false }), event(3, { variance: { outcome: "held" } })]);
    db.paymentEvent.findUnique.mockResolvedValue({ amount: "12000", payload: { rideId: 7 } });
    db.transportBooking.findUnique.mockResolvedValue(ride);
    db.transportBooking.updateMany.mockResolvedValue({ count: 1 });
    expect(await settleStrandedRides(at)).toEqual({ checked: 1, settled: 1 });
  });
});

describe("POST /api/customer/rides", () => {
  const app = express().use(express.json()).use("/rides", rides);
  const paid = { ...stay, id: 9, userId: 5, propertyId: 3, checkIn: new Date(Date.now() - 86_400_000), checkOut: new Date(Date.now() + 86_400_000), property: { ...stay.property, title: "Home" } };

  it("saves an unpaid ride at our own price", async () => {
    db.booking.findUnique.mockResolvedValue(paid);
    db.transportBooking.create.mockResolvedValue({ id: 7 });
    const answer = await request(app).post("/rides").send({ ...ask, amount: 1, userId: 99 }).expect(201);
    expect(answer.body.amount).toBeGreaterThan(2000);
    expect(db.transportBooking.create.mock.calls[0][0].data).toMatchObject({ userId: 5, status: "PAYMENT_PENDING", paymentStatus: "UNPAID", paymentRef: "ADDRIDE:9", amount: answer.body.amount });
  });

  it("changes the unpaid ride instead of adding another, but not while it is being paid", async () => {
    db.booking.findUnique.mockResolvedValue(paid);
    db.transportBooking.findFirst.mockResolvedValue({ id: 7 });
    db.paymentEvent.findMany.mockResolvedValue([]);
    db.transportBooking.updateMany.mockResolvedValue({ count: 1 });
    await request(app).post("/rides").send(ask).expect(201);
    expect(db.transportBooking.create).not.toHaveBeenCalled();
    db.paymentEvent.findMany.mockResolvedValue([{ status: "PENDING", createdAt: new Date(), payload: { rideId: 7 } }]);
    await request(app).post("/rides").send(ask).expect(409);
  });

  it("knows nothing about someone else's stay or ride", async () => {
    db.booking.findUnique.mockResolvedValue({ ...paid, userId: 6 });
    await request(app).post("/rides").send(ask).expect(404);
    db.transportBooking.findUnique.mockResolvedValue({ ...ride, userId: 6 });
    await request(app).get("/rides/7/payment").expect(404);
  });
});
