import { expect, it } from "vitest";
import { daysLeft, runsOut } from "./eventScene";

it("says how many days an event has left, only while it runs and a week or less remains", () => {
  const afcon = (today: string) => daysLeft(today, "2027-06-19", "2027-07-17");
  expect(["2027-06-18", "2027-06-19", "2027-07-09", "2027-07-10", "2027-07-13", "2027-07-16", "2027-07-17", "2027-07-18"].map(afcon)).toEqual([null, null, null, "7 days left", "4 days left", "1 day left", "Last day", null]);
  expect(daysLeft("2027-02-07", "2027-02-07", "2027-02-07")).toBe("Today");
  expect(daysLeft("2027-02-07", "2027-02-07", null)).toBe("Today");
  expect(daysLeft("2027-02-07", null, null)).toBeNull();
});

it("runs a ring out over the last week and warms as the end comes close", () => {
  const afcon = (today: string) => runsOut(today, "2027-06-19", "2027-07-17");
  expect(afcon("2027-07-09")).toBeNull();
  expect(afcon("2027-07-10")).toEqual({ part: 1, heat: 0 });
  expect(["2027-07-12", "2027-07-13", "2027-07-14", "2027-07-15", "2027-07-17"].map((day) => afcon(day)?.heat)).toEqual([0, 1, 1, 2, 2]);
  expect(afcon("2027-07-17")?.part).toBe(0.07);
  expect(runsOut("2027-02-07", "2027-02-07", "2027-02-07")).toBeNull();
});
