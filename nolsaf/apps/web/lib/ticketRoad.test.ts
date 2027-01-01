import { describe, expect, it } from "vitest";
import { roadStop, toGo } from "./ticketRoad";

describe("the road on a ticket", () => {
  it("knows the stop on the road", () => {
    const at = (today: string, starts: string | null = "2027-02-21") => roadStop(today, "2027-02-20", starts, starts && "2027-02-22");
    expect([at("2026-12-31"), at("2027-02-20"), at("2027-02-21"), at("2027-02-22"), at("2027-02-23")]).toEqual([0, 1, 2, 2, 3]);
    expect([at("2026-12-31", null), at("2027-02-23", null)]).toEqual([0, 1]);
  });
  it("counts the days", () => {
    const at = (today: string) => toGo(today, "2027-02-21", "2027-02-22");
    expect([at("2026-12-31"), at("2027-02-20"), at("2027-02-21"), at("2027-02-23")]).toEqual(["52 days to go", "Tomorrow", "On now", null]);
    expect([toGo("2027-02-21", "2027-02-21", null), toGo("2027-02-21", null, null)]).toEqual(["Today", null]);
  });
});
