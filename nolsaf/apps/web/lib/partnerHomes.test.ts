import { expect, it } from "vitest";
import { readHomeRequest } from "./homeRequest";
import { leadFor } from "./partnerHomeLead";
import { needLine, stageWords } from "./partnerHomes";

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
