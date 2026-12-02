import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));

import { eatDayBounds, OWNER_TODAY_BOOKING_SELECT } from "../routes/owner.booking";

describe("owner workspace /today", () => {
  it("only selects Booking fields that exist (roomType does not; it broke the endpoint)", () => {
    const scalars = new Set(Object.keys(Prisma.BookingScalarFieldEnum));
    const relations = new Set(["property", "user"]);
    for (const key of Object.keys(OWNER_TODAY_BOOKING_SELECT)) {
      expect(scalars.has(key) || relations.has(key), `Booking has no field "${key}"`).toBe(true);
    }
  });

  it("uses the Tanzania day, not the server's UTC day", () => {
    // 22:30 UTC on 1 Dec is 01:30 EAT on 2 Dec: today is 2 Dec in Tanzania.
    const { start, end } = eatDayBounds(new Date("2026-12-01T22:30:00Z"));
    expect(start.toISOString()).toBe("2026-12-01T21:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-02T21:00:00.000Z");
    // 20:00 UTC on 1 Dec is 23:00 EAT on 1 Dec: still 1 Dec.
    expect(eatDayBounds(new Date("2026-12-01T20:00:00Z")).start.toISOString()).toBe("2026-11-30T21:00:00.000Z");
  });
});
