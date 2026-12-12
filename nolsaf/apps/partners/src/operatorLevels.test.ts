import { expect, it } from "vitest";
import { parseOperatorLevelGuide } from "./operatorLevels";
const guide = () => ({ revenueCurrency: "USD", tiers: [{ level: "SILVER", requirements: { tours: 27, revenue: 3210, rating: 4.1, reviews: 10 }, benefits: { badge: "API badge", visibility: "API visibility", payout: "API handling" } }] });
it("retains actual API requirements and benefit descriptions",()=>{expect(parseOperatorLevelGuide(guide())).toEqual(guide());});
it("does not invent a ladder for absent, incomplete or duplicate API data",()=>{for(const bad of [undefined, {}, { ...guide(), revenueCurrency: "" }, { ...guide(),tiers:[guide().tiers[0],guide().tiers[0]] }, { ...guide(),tiers:[{...guide().tiers[0],requirements:{...guide().tiers[0].requirements,tours:-1}}] }, { ...guide(),tiers:[{...guide().tiers[0],benefits:{badge:null,visibility:123,payout:"Standard"}}] }])expect(parseOperatorLevelGuide(bad)).toBeNull();});
