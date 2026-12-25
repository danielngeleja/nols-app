import { expect, it, vi } from "vitest";
import { bookingPulse, momentWhere } from "./bookingPulse.js";

const now = Date.parse("2026-12-24T22:30:00Z"); // 01:30 on the 25th in Tanzania
it("puts each booking on its Tanzanian day and compares with the two weeks before", async () => {
  const count = vi.fn(async (_ask: any) => 3);
  const pulse = await bookingPulse({ booking: { count, findMany: async () => [{ createdAt: new Date("2026-12-24T21:10:00Z") }, { createdAt: new Date("2026-12-24T20:50:00Z") }] } }, now);
  expect(pulse.days).toHaveLength(14);
  expect(pulse.days.slice(-2)).toEqual([{ day: "2026-12-24", made: 1 }, { day: "2026-12-25", made: 1 }]);
  expect(pulse).toMatchObject({ made: 2, before: 3, came: 3, due: 6 });
  expect(count.mock.calls[0][0].where.createdAt).toEqual({ gte: new Date("2026-11-27T21:00:00Z"), lt: new Date("2026-12-11T21:00:00Z") });
});
it("means today for arriving and leaving, and seven days for the week", () => {
  const day = { gte: new Date("2026-12-24T21:00:00Z"), lt: new Date("2026-12-25T21:00:00Z") };
  expect(momentWhere("arriving", now)).toEqual({ status: "CONFIRMED", checkIn: day });
  expect(momentWhere("leaving", now)).toMatchObject({ checkOut: day });
  expect((momentWhere("week", now) as any).checkIn.lt).toEqual(new Date("2026-12-31T21:00:00Z"));
});
