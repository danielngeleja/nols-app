import { describe, expect, it, vi } from "vitest";

vi.mock("@nolsaf/prisma", () => ({ prisma: {} }));

import { forecastAccuracy, movement, recommend, worstDriver } from "./companyAdvice.js";
import type { Signal } from "./companyRoute.js";

const month = (i: number) => `2026-${String(i + 1).padStart(2, "0")}`;
const series = (rows: Array<Record<string, number>>) => rows.map((values, i) => ({ month: month(i), values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { value: v, basis: "RECORDED" as const }])) }));
const signal = (key: string, figures: Signal["figures"] = []): Signal => ({ key, rule: key, title: key, severity: "HIGH", detail: "", figures, href: "/admin/finance" });

describe("recommendations name their rule and the driver that moved", () => {
  // Bookings fell 18% while average value and take rate held: the gap is volume.
  const h = series([
    ...Array.from({ length: 3 }, () => ({ revenue: 1000, bookings: 100, avgValue: 50, takeRate: 20 })),
    ...Array.from({ length: 3 }, () => ({ revenue: 820, bookings: 82, avgValue: 50, takeRate: 20 })),
  ]);

  it("measures a quarter against the quarter before", () => {
    expect(movement(h, "bookings")).toMatchObject({ change: -18, window: "QUARTER" });
    expect(worstDriver(h, "revenue")?.worst.key).toBe("bookings");
  });

  it("for an off-route goal", () => {
    const recs = recommend({ signals: [signal("goalOffRoute:gl_a")], goals: [{ ref: "gl_a", title: "Grow revenue", metricKey: "revenue" }], history: h });
    expect(recs).toHaveLength(1);
    expect(recs[0].rule).toBe("Driver that moved most");
    expect(recs[0].text).toMatch(/Paid bookings moved -18%/);
    expect(recs[0].text).toMatch(/gap is in paid bookings/);
    expect(recs[0].href).toBe("/admin/sales");
  });

  it("says so when no driver fell", () => {
    const up = series([{ revenue: 100, bookings: 10, avgValue: 10, takeRate: 10 }, { revenue: 110, bookings: 11, avgValue: 10, takeRate: 10 }]);
    const [rec] = recommend({ signals: [signal("goalOffRoute:gl_a")], goals: [{ ref: "gl_a", title: "Grow", metricKey: "revenue" }], history: up });
    expect(rec.text).toMatch(/No driver moved the wrong way/);
  });

  it("treats a rising cost as the bad direction", () => {
    const costs = series([{ net: -10, revenue: 100, totalCosts: 110 }, { net: -50, revenue: 100, totalCosts: 150 }]);
    expect(worstDriver(costs, "net")?.worst.key).toBe("totalCosts");
  });

  it("for costs outrunning revenue, the cost that grew most", () => {
    const h2 = series([{ totalCosts: 200, payrollCost: 100 }, { totalCosts: 300, payrollCost: 110 }]);
    const [rec] = recommend({ signals: [signal("costsOutrunning")], goals: [], history: h2 });
    expect(rec.text).toMatch(/^Costs other than payroll grew faster/);
  });

  it("for a short runway, the loss that gives the runway back", () => {
    const h3 = series([{ cash: 6_000_000, runwayMonths: 3 }]);
    const [rec] = recommend({ signals: [signal("shortRunway", [{ label: "Runway", value: 3, unit: "MONTHS" }])], goals: [], history: h3 });
    expect(rec.figures[0].value).toBe(2_000_000);
    expect(rec.figures[1].value).toBe(1_000_000);
  });

  it("for no other signal: nothing invented", () => {
    expect(recommend({ signals: [signal("cashNotDeclared"), signal("unlockedFx")], goals: [], history: h })).toEqual([]);
  });
});

describe("forecast accuracy", () => {
  it("scores each stored forecast against the seal of its month", () => {
    const seals = [
      { month: "2026-09", values: { revenue: { value: 100, basis: "RECORDED" as const } }, forecasts: { revenue: [{ month: "2026-10", low: 90, likely: 110, high: 130 }, { month: "2026-11", low: 95, likely: 120, high: 140 }] } },
      { month: "2026-10", values: { revenue: { value: 120, basis: "RECORDED" as const } } },
      { month: "2026-11", values: { revenue: { value: 150, basis: "RECORDED" as const } } },
    ];
    const [rev] = forecastAccuracy(seals);
    expect(rev.checked).toBe(2);
    expect(rev.inRange).toBe(1);
    expect(rev.inRangePercent).toBe(50);
    expect(rev.lines[0]).toMatchObject({ month: "2026-10", inRange: true, errorPercent: 8.3 });
    expect(rev.lines[1]).toMatchObject({ month: "2026-11", inRange: false, errorPercent: 20 });
    // A month not yet sealed is not scored.
    expect(forecastAccuracy(seals.slice(0, 1))).toEqual([]);
  });
});
