import { describe, expect, it } from "vitest";
import { dearestDay, tripDays, type DayEstimate } from "./nolscopeDays";

const trip = (leg: object = { type: "bus", durationHours: 6.5, legCostAvg: 80 }): DayEstimate => ({
  totalAvg: 1550, totalMin: 1300, totalMax: 1900, route: [{ code: "ARUSHA", days: 1 }, { code: "SERENGETI", days: 3 }],
  breakdown: {
    visa: { total: 100 }, parkFees: { detail: [{ destination: "SERENGETI", subtotal: 480 }] }, transport: { detail: [{ from: "ARUSHA", to: "SERENGETI", ...leg }] },
    accommodation: { detail: [{ destination: "ARUSHA", subtotalAvg: 120 }, { destination: "SERENGETI", subtotalAvg: 600 }] }, tips: { total: 70 }, travelInsurance: { total: 60 }, governmentCharges: { total: 40 },
  },
});
const name = (code: string) => ({ ARUSHA: "Arusha", SERENGETI: "Serengeti" })[code] ?? code;

describe("a trip told day by day", () => {
  it("has one day for each night and one to go home, and adds up to the total", () => {
    const days = tripDays(trip(), name);
    expect(days.map((day) => day.says)).toEqual(["You arrive in Arusha", "You take the bus to Serengeti, about 6.5 hours", "A full day in Serengeti", "A full day in Serengeti", "You travel home"]);
    expect(days.reduce((sum, day) => sum + day.total, 0)).toBeCloseTo(1550);
    expect(days[1].costs).toEqual([{ kind: "stay", label: "Stay", amount: 200 }, { kind: "park", label: "Park entry", amount: 160 }, { kind: "road", label: "Transfer", amount: 80 }]);
    expect(dearestDay(days)).toBe(1);
  });
  it("says when a fare is missing instead of showing nothing", () => {
    const day = tripDays(trip({ status: "no-data" }), name)[1];
    expect(day.note).toMatch(/not known/);
    expect(day.costs.some((cost) => cost.label === "Transfer")).toBe(false);
  });
  it("leaves out what costs nothing", () => {
    const free = trip(); free.breakdown.visa.total = 0; delete free.breakdown.governmentCharges;
    expect(tripDays(free, name)[0].costs.map((cost) => cost.label)).toEqual(["Stay"]);
  });
});
