import { expect, it } from "vitest";
import { propertyDetailHref } from "./propertyNavigation";
import { comingDays, dayAfter, readTrip, todayInTanzania, tripDates, tripNights, weekendFrom, writeTrip } from "./stayTrip";

const read = (query: string) => readTrip(new URLSearchParams(query), "2027-01-10");
const none = { checkIn: "", checkOut: "", guests: 0 };

it("reads a search and drops what cannot be a stay", () => {
  expect(read("checkIn=2027-01-12&checkOut=2027-01-15&guests=3")).toEqual({ checkIn: "2027-01-12", checkOut: "2027-01-15", guests: 3 });
  for (const bad of ["", "checkIn=2027-01-09&checkOut=2027-01-15", "checkIn=2027-01-12", "checkIn=2027-02-30&checkOut=2027-03-04", "checkIn=2027-01-15&checkOut=2027-01-12", "guests=-2", "guests=x"]) expect(read(bad)).toEqual(none);
});
it("writes only what was chosen", () => {
  expect(writeTrip(new URLSearchParams("q=a&guests=4&checkIn=x"), { ...none, guests: 2 }).toString()).toBe("q=a&guests=2");
});
it("says dates and nights plainly", () => {
  expect(tripDates("2027-01-12", "2027-01-15")).toBe("12 to 15 Jan");
  expect(tripDates("2027-01-30", "2027-02-02")).toBe("30 Jan to 2 Feb");
  expect(tripNights("2027-01-30", "2027-02-02")).toBe(3);
  expect(dayAfter("2026-12-31")).toBe("2027-01-01");
  expect(todayInTanzania(new Date("2027-01-09T22:00:00Z"))).toBe("2027-01-10");
});
it("knows the coming days and weekends", () => {
  expect(comingDays(3, "2026-12-31")).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"]);
  expect(weekendFrom("2026-12-22")).toEqual(["2026-12-25", "2026-12-27"]);
  expect(weekendFrom("2026-12-25")).toEqual(["2026-12-25", "2026-12-27"]);
  expect(weekendFrom("2026-12-26")).toEqual(["2026-12-26", "2026-12-27"]);
  expect(weekendFrom("2026-12-27")).toEqual(["2027-01-01", "2027-01-03"]);
});
it("opens the stay with the dates and people of the list it came from", () => {
  const url = new URL(propertyDetailHref("lake", "/public/properties?checkIn=2090-01-12&checkOut=2090-01-15&guests=3"), "https://sample.test");
  expect(Object.fromEntries(url.searchParams)).toEqual({ returnTo: "/public/properties?checkIn=2090-01-12&checkOut=2090-01-15&guests=3", checkIn: "2090-01-12", checkOut: "2090-01-15", guests: "3" });
  expect(propertyDetailHref("lake", "/public/properties?rental=long-stay&checkIn=2090-01-12&checkOut=2090-01-15")).not.toContain("&checkIn");
  expect(propertyDetailHref("lake")).toBe("/public/properties/lake");
});
