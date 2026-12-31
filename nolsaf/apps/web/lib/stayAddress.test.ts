import { expect, it } from "vitest";
import { stayAddress, stayArea } from "./stayAddress";

it("says street, ward, district and region, once each", () => {
  expect(stayAddress({ street: "Lumumba Street", ward: "KARIAKOO", district: "Ilala", city: "Dar es Salaam", regionName: "DAR-ES-SALAAM", country: "Tanzania" })).toBe("Lumumba Street, Kariakoo, Ilala, Dar es Salaam");
  expect(stayAddress({ street: null, ward: "Sinza", district: "Ubungo", regionName: "Dar es Salaam", country: "Tanzania" })).toBe("Sinza, Ubungo, Dar es Salaam");
  expect(stayAddress({ ward: "Moshi", district: "MOSHI", regionName: "Kilimanjaro" })).toBe("Moshi, Kilimanjaro");
  expect(stayAddress({ city: "Arusha", country: "Tanzania" })).toBe("Arusha");
  expect(stayAddress({ country: "Tanzania" })).toBe("Tanzania");
});

it("keeps a card to street, ward and district", () => {
  const home = { ward: "MBURAHATI", district: "UBUNGO", city: "DAR ES SALAAM", regionName: "DAR-ES-SALAAM" };
  expect(stayArea(home)).toBe("Mburahati, Ubungo");
  expect(stayArea({ ...home, street: "Lumumba Street" })).toBe("Lumumba Street, Mburahati, Ubungo");
  expect(stayArea({ ward: "Sinza", regionName: "Dar es Salaam" })).toBe("Sinza, Dar es Salaam");
  expect(stayArea({ location: "ARUSHA, Arusha, Tanzania" })).toBe("Arusha, Tanzania");
  expect(stayArea({})).toBe("Tanzania");
});
