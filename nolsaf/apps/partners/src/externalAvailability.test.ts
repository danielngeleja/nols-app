import { beforeEach, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@nolsaf/native-ui", () => ({ apiRequest: request }));
import { availabilityRoomOptions, checkExternalAvailability, createExternalBlock, emptyExternalGuest, externalBlockPayload } from "./externalAvailability";
const input = { propertyId: 7, from: "2026-12-12", to: "2026-12-15", roomCode: "Double", quantity: 3, source: "BOOKING_COM", notes: "", guest: { ...emptyExternalGuest, guestName: "Guest", nationality: "Tanzania" } };
beforeEach(() => { request.mockReset(); });
it("sends the API’s real quantity field and explicit Tanzania stay boundaries", () => {
  const body = externalBlockPayload(input);
  expect(body).toMatchObject({ bedsBlocked: 3, startDate: "2026-12-12T00:00:00+03:00", endDate: "2026-12-15T00:00:00+03:00", guestName: "Guest", nationality: "Tanzania" });
  expect(body).not.toHaveProperty("quantity");
  expect(body.amountPaid).toBeUndefined();
  expect(body.roomRate).toBeUndefined();
});
it("uses registered room metadata, including JSON specs and custom unit names", () => {
  const [room] = availabilityRoomOptions(JSON.stringify([{ roomType: "Other", otherRoomType: "Garden apartment", code: "GARDEN", roomsCount: 4, floorDistribution: { 1: 4 } }]));
  expect(room).toMatchObject({ roomCode: "GARDEN", roomType: "Garden apartment", roomsCount: 4, floorDistribution: { 1: 4 } });
});
it("calculates only entered rates and preserves an explicit zero payment", () => {
  expect(externalBlockPayload({ ...input, guest: { ...input.guest, roomRate: "100", currency: "usd", amountPaid: "0" } })).toMatchObject({ calculatedAmount: 900, amountPaid: 0, currency: "USD" });
});
it("requires the same guest identity fields and valid dates as web", () => {
  expect(() => externalBlockPayload({ ...input, guest: emptyExternalGuest })).toThrow("guest");
  expect(() => externalBlockPayload({ ...input, to: input.from })).toThrow("departure");
});
it("checks capacity and conflicts again before writing the block", async () => {
  request.mockResolvedValueOnce({ conflictingBookings: [], conflictingBlocks: [] }).mockResolvedValueOnce({ byRoomType: { Double: { availableRooms: 4 } } }).mockResolvedValueOnce({ id: 99 });
  const body = externalBlockPayload(input);
  expect(await createExternalBlock("session", body)).toEqual({ id: 99 });
  expect(request).toHaveBeenLastCalledWith("/api/owner/availability/blocks", { token: "session", method: "POST", body });
});
it("does not write when quantity exceeds the available inventory", async () => {
  request.mockResolvedValueOnce({ conflictingBookings: [], conflictingBlocks: [] }).mockResolvedValueOnce({ byRoomType: { Double: { availableRooms: 2 } } });
  await expect(createExternalBlock("session", externalBlockPayload(input))).rejects.toThrow("Only 2 rooms");
  expect(request.mock.calls.some(call => call[1]?.method === "POST")).toBe(false);
});
it("fails closed if the conflict check is unavailable", async () => {
  request.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({ byRoomType: { Double: { availableRooms: 4 } } });
  await expect(createExternalBlock("session", externalBlockPayload(input))).rejects.toThrow("Offline");
  expect(request.mock.calls.some(call => call[1]?.method === "POST")).toBe(false);
});
it("does not proceed over an existing NoLSAF booking", async () => {
  request.mockResolvedValueOnce({ conflictingBookings: [{ id: 1 }], conflictingBlocks: [] }).mockResolvedValueOnce({ byRoomType: { Double: { availableRooms: 4 } } });
  await expect(checkExternalAvailability("session", externalBlockPayload(input))).rejects.toThrow("NoLSAF bookings overlap");
});
