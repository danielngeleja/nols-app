import { expect, it } from "vitest";
import { readHomeRequest } from "./homeRequest";
import { leadFor } from "./partnerHomeLead";
import { arrival, lengthOf, needLine, stageWords, timeLeft, whereWords } from "./partnerHomes";

const ask = readHomeRequest(["Find a home for me", "Near: Institute of Finance Management, Dar es Salaam", "Kind: Apartment", "Bedrooms: 2", "Stay: 4 months from 2 February 2027", "Point: -6.81380, 39.29360"].join("\n"))!;
it("says what they need, and opens a new lead with it", () => {
  expect(ask.at).toEqual([39.2936, -6.8138]);
  expect(needLine(ask)).toBe("Apartment, 2 bedrooms, 4 months from 2 February 2027");
  const lead = leadFor(ask);
  expect(lead).toMatchObject({ propertyType: "Apartment", proposedProduct: "MARKETPLACE" });
  expect(lead.region.toLowerCase()).toMatch(/dar.es.salaam/);
  expect(leadFor(readHomeRequest("Find a home for me\nNear: A spot on the map\nStay: 3 nights")!).region).toBe("");
});
it("says where it stands", () => {
  expect(stageWords({ stage: "GIVEN", ended: false })).toBe("New for you");
  expect(stageWords({ stage: "LOOKING", ended: true })).toBe("Ended");
  expect(stageWords({ stage: "FOUND", ended: true, sharedAt: "2027-01-02", bookedAt: "2027-01-03" })).toBe("They booked it");
});
it("names the known place beside a point, and the day they come", () => {
  const spot = readHomeRequest("Find a home for me\nNear: A spot on the map\nStay: 3 nights from 29 January 2027")!, now = Date.parse("2027-01-01T08:00:00Z");
  expect(whereWords(spot, { name: "Mikocheni", area: "Dar es Salaam", km: 0.4 })).toEqual({ name: "Close to Mikocheni", around: "Dar es Salaam" });
  expect(whereWords(spot, { name: "Mikocheni", area: "Dar es Salaam", km: 4.2 }).name).toBe("4.2 km from Mikocheni");
  expect(whereWords(ask, null)).toEqual({ name: "Institute of Finance Management", around: "Dar es Salaam" });
  expect([arrival(spot, now), lengthOf(spot)]).toEqual([{ day: "29 Jan 2027", away: "in 28 days" }, "3 nights"]);
  expect(arrival(readHomeRequest("Find a home for me\nNear: Posta\nStay: 6 months, date not decided")!)).toBeNull();
});
it("counts the time to answer", () => {
  const at = "2027-01-01T06:00:00Z", replyBy = "2027-01-02T06:00:00Z", on = (now: string) => timeLeft({ at, replyBy }, Date.parse(now));
  expect(on("2027-01-01T18:00:00Z")).toMatchObject({ left: "12 hours left", used: 0.5, state: "calm" });
  expect(on("2027-01-02T03:00:00Z")).toMatchObject({ left: "3 hours left", state: "soon" });
  expect(on("2027-01-04T07:00:00Z")).toMatchObject({ left: "Late by 2 days", used: 1, state: "late" });
  expect(timeLeft({ at, replyBy: null })).toBeNull();
});
