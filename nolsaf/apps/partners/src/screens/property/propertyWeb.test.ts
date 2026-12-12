import { describe, expect, it } from "vitest";
import { propertyListingWebUrl, longStayWorkspaceWebUrl } from "./propertyWeb";
describe("Listing web destinations", () => {
 it("uses the configured web origin and same draft id", () => expect(propertyListingWebUrl({webUrl: "https://owners.example.com/", apiUrl: "https://api.example.com", platform: "ios", propertyId: 24})).toBe("https://owners.example.com/owner/properties/add?id=24"));
 it("maps local web development to the Android emulator host", () => expect(propertyListingWebUrl({webUrl: "", apiUrl: "http://localhost:4000", platform: "android"})).toBe("http://10.0.2.2:3000/owner/properties/add"));
 it("keeps localhost for desktop web and iOS", () => expect(propertyListingWebUrl({webUrl: "", apiUrl: "http://localhost:4000", platform: "web"})).toBe("http://localhost:3000/owner/properties/add"));
 it("opens the listings page while choosing which draft to resume", () => expect(propertyListingWebUrl({webUrl: "https://www.nolsaf.com", apiUrl: "", platform: "ios", showDrafts: true})).toBe("https://www.nolsaf.com/owner/properties"));
 it("rejects non-web schemes", () => expect(() => propertyListingWebUrl({webUrl: "javascript:alert(1)", apiUrl: "", platform: "ios"})).toThrow());
});

it("opens the real owner long-stay workflow without passing auth tokens",()=>expect(longStayWorkspaceWebUrl({webUrl:"https://www.nolsaf.com",apiUrl:"https://api.nolsaf.com",platform:"android"})).toBe("https://www.nolsaf.com/owner/long-stays"));
