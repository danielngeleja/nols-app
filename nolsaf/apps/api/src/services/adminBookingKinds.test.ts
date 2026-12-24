import { expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ transportBooking: { findMany: vi.fn() }, tenancy: { findMany: vi.fn() }, eventHireRequest: { findMany: vi.fn() } }));
vi.mock("@nolsaf/prisma", () => ({ prisma: db }));
import { getBookingKinds } from "./adminBookingKinds.js";

it("reads whole EAT days, and an event follows its booking once there is one", async () => {
  const at = new Date("2026-12-24T09:00:00Z"), property = { title: "Hall" };
  db.transportBooking.findMany.mockResolvedValue([{ fromRegion: "Dar es Salaam", property: null, toDistrict: "Moshi", amount: "20000", status: "COMPLETED", scheduledDate: at, createdAt: at, user: null }]);
  db.tenancy.findMany.mockResolvedValue([]);
  db.eventHireRequest.findMany.mockResolvedValueOnce([
    { reference: "EV-1", status: "WAITING_OWNER", startsAt: at, createdAt: at, client: { name: "A" }, property, booking: null },
    { reference: "EV-2", status: "BOOKED", startsAt: at, createdAt: at, client: { name: "B" }, property, booking: { reference: "EB-2", status: "AWAITING_PAYMENT", total: 900000, currency: "TZS" } },
  ]);
  const kinds = await getBookingKinds("2026-12-01", "2026-12-24");
  expect(kinds.transport[0]).toMatchObject({ what: "Dar es Salaam to Moshi", amount: 20000, currency: "TZS" });
  expect(kinds.eventHire.map((row) => [row.ref, row.status, row.amount])).toEqual([["EV-1", "WAITING_OWNER", null], ["EB-2", "PAYMENT_PENDING", 900000]]);
  expect(db.tenancy.findMany.mock.calls[0][0].where.createdAt).toEqual({ gte: new Date("2026-11-30T21:00:00Z"), lte: new Date("2026-12-24T20:59:59.999Z") });
  db.eventHireRequest.findMany.mockRejectedValueOnce({ code: "P2021" });
  expect((await getBookingKinds("2026-12-01", "2026-12-24")).eventHire).toEqual([]);
});
