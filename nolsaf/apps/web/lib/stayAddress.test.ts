import { expect, it } from "vitest";
import { stayAddress } from "./stayAddress";

it("says street, ward, district and region, once each", () => {
  expect(stayAddress({ street: "Lumumba Street", ward: "KARIAKOO", district: "Ilala", city: "Dar es Salaam", regionName: "DAR-ES-SALAAM", country: "Tanzania" })).toBe("Lumumba Street, Kariakoo, Ilala, Dar es Salaam");
  expect(stayAddress({ street: null, ward: "Sinza", district: "Ubungo", regionName: "Dar es Salaam", country: "Tanzania" })).toBe("Sinza, Ubungo, Dar es Salaam");
  expect(stayAddress({ ward: "Moshi", district: "MOSHI", regionName: "Kilimanjaro" })).toBe("Moshi, Kilimanjaro");
  expect(stayAddress({ city: "Arusha", country: "Tanzania" })).toBe("Arusha");
  expect(stayAddress({ country: "Tanzania" })).toBe("Tanzania");
});
