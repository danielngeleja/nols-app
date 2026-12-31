import { expect, it } from "vitest";
import { homeRequestLine, isJoining, joinHref, needBody, needFrom, readHomeRequest } from "./homeRequest";
import { SPOT_NAME, type NearAsk } from "./nearPlace";

const ask: NearAsk = { place: { name: "Mbagala", area: "Dar es Salaam", kind: "area", at: [39.2641, -6.9014] }, per: "month", size: "2" };
const noTrip = { checkIn: "", checkOut: "", guests: 1 };

it("opens on what they already told us", () => {
  expect(needFrom(ask, noTrip)).toMatchObject({ per: "month", bedrooms: "2", length: 6, from: "" });
  expect(needFrom({ ...ask, per: "night" }, { checkIn: "2027-01-10", checkOut: "2027-01-14", guests: 2 })).toMatchObject({ from: "2027-01-10", length: 4 });
});
it("sends the point the right way round, and no furniture for a night", () => {
  expect(needBody(ask, { ...needFrom(ask, noTrip), per: "night", furnishing: "SEMI", budget: "90000" }, "en")).toMatchObject({ lat: -6.9014, lng: 39.2641, furnishing: null, budget: 90000 });
  expect(needBody({ ...ask, place: { ...ask.place, name: SPOT_NAME, area: "" } }, needFrom(ask, noTrip), "en")).toMatchObject({ place: "A spot on the map", area: null });
});
it("reads a request out of the chat, and leaves other messages alone", () => {
  const read = readHomeRequest("Find a home for me\nNear: Mbagala, Dar es Salaam\nKind: Apartment\nBedrooms: 2\nStay: 6 months from 10 January 2027\nPoint: -6.90140, 39.26410\nNote: Budget: ask me")!;
  expect(read.map).toBe("https://www.google.com/maps/search/?api=1&query=-6.90140,39.26410");
  expect(read.facts.at(-1)).toEqual({ name: "Note", value: "Budget: ask me" });
  expect(homeRequestLine(read)).toBe("Apartment, 2 bedrooms · Mbagala, Dar es Salaam · 6 months from 10 January 2027");
  expect(readHomeRequest("Find a home for me please")).toBeNull();
  expect(readHomeRequest("Find a home for me\nNear: x\nPoint: javascript:alert(1)")!.map).toBeNull();
});

it("sends them to an account and back to the same page, with what was kept", () => {
  expect(decodeURIComponent(joinHref("register", "/public/properties", "?rental=long-stay&twiga=open"))).toBe("/account/register?next=/public/properties?rental=long-stay&twiga=handoff");
  expect(["/login", "/account/register", "/account/onboard/traveller"].every(isJoining)).toBe(true);
  expect(["/account", "/public/properties", "/account/registered", null].some(isJoining)).toBe(false);
});
