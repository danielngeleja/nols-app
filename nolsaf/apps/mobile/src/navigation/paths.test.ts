// @ts-expect-error The app has no types for Node; this file only runs in tests.
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

import { EVENT_LINKS } from "./links";

// The router's own reader of addresses, without the parts that need a phone.
const require = createRequire(import.meta.url);
const at = require.resolve("@react-navigation/core").replace(/\\/g, "/").replace(/\/lib\/.*$/, "/lib/module/getStateFromPath.js");
const read = async (path: string) => {
  const { getStateFromPath } = (await import(/* @vite-ignore */ `file:///${at}`)) as typeof import("@react-navigation/core");
  return getStateFromPath(path, { initialRouteName: "Onboarding", screens: { Register: "register", ...EVENT_LINKS } } as never)?.routes.map((r) => [r.name, r.params]);
};

describe("addresses of shared links", () => {
  it("opens an event with its partner and city, and home behind it", async () => {
    const routes = await read("/public/events/kili-2027?by=0123456789abcdef0123&city=moshi&channel=whatsapp&utm=x");
    expect(routes?.map((r) => r[0])).toEqual(["Onboarding", "Event"]);
    expect(routes?.[1][1]).toMatchObject({ slug: "kili-2027", by: "0123456789abcdef0123", city: "moshi", channel: "whatsapp" });
  });
  it("opens the list, and tickets", async () => {
    expect((await read("/public/events"))?.[1][0]).toBe("Events");
    expect((await read(`/public/entries/${"a".repeat(32)}`))?.[1]).toEqual(["EventTickets", { order: "a".repeat(32) }]);
    expect(await read("/public/properties/lodge")).toBeUndefined();
  });
});
