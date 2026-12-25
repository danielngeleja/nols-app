import { expect, test } from "vitest";
import { groupStayReturn, keepEventTrip, readEventTrip } from "./eventTrip";
import { groupStayPath } from "./groupStayLink";
import { eventReturn } from "./propertyNavigation";
import { validatedPostAuthTarget } from "./postAuthRouting";

const box = () => { const all = new Map<string, string>(); return { getItem: (k: string) => all.get(k) ?? null, setItem: (k: string, v: string) => void all.set(k, v) }; };
const event = "/public/events/sample-run?by=abc&city=moshi";

test("nights and people are one record, whoever shared the link, and cities never mix", () => {
  const store = box();
  keepEventTrip(event, { people: 12 }, store);
  keepEventTrip("/public/events/sample-run?city=moshi", { checkIn: "2027-02-06", checkOut: "2027-02-08" }, store);
  expect(readEventTrip(event, store)).toEqual({ checkIn: "2027-02-06", checkOut: "2027-02-08", people: 12 });
  expect(readEventTrip("/public/events/sample-run?city=arusha", store)).toEqual({});
  keepEventTrip(event, { people: 0, checkOut: "2027-02-01" }, store);
  expect(readEventTrip(event, store)).toEqual({});
});

test("the group request opens with the same rooms and knows the way back, also after signing in", () => {
  const url = new URL(groupStayPath({ checkIn: "2027-02-06", checkOut: "2027-02-08", people: 9, share: 2, type: "event", back: event }), "https://sample.test");
  expect(url.searchParams.get("people")).toEqual("9");
  expect(url.searchParams.get("share")).toEqual("2");
  expect(eventReturn(url.search)).toEqual(event);
  const next = groupStayReturn(url.search);
  expect(eventReturn(new URL(next, "https://sample.test").search)).toEqual(event);
  expect(new URL(next, "https://sample.test").searchParams.get("people")).toEqual(null);
  expect(validatedPostAuthTarget(next, "", "CUSTOMER")).toEqual(next);
  expect(groupStayReturn("?returnTo=https://evil.test")).toEqual("/public/group-stays");
});
