import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { calculateDistance, usualFare } from "../lib/rideFare";

/** The guest sees the web app's fare and is charged the API's, so they must agree. */
it("charges the fare the booking page shows", async () => {
  const web = await import(pathToFileURL(path.resolve(__dirname, "../../../web/lib/transportFareCalculator.ts")).href);
  const quiet = new Date("2026-12-22T09:00:00Z");
  const from = { latitude: -6.8781, longitude: 39.2026 };
  for (const type of ["BODA", "BAJAJI", "CAR", "XL", "PREMIUM"] as const) {
    for (const to of [{ latitude: -6.88, longitude: 39.203 }, { latitude: -6.75, longitude: 39.28 }, { latitude: -6.44, longitude: 38.9 }]) {
      const shown = web.calculateTransportFare(from, to, "TZS", quiet, type);
      expect(calculateDistance(from, to)).toBe(shown.distance);
      expect(usualFare(shown.distance, type)).toBe(shown.total);
    }
  }
});
