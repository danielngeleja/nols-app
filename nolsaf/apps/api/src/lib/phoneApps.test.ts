import { beforeAll, describe, expect, it } from "vitest";
import { appSender } from "./phoneApps.js";

beforeAll(() => { process.env.JWT_SECRET ||= "test-secret"; });

describe("reports from the phone apps", () => {
  const good = { app: "traveller", screen: "BookingDetailsScreen", version: "0.1.3 (55)", os: "Android 14", phone: "abc123def456ghi7" };

  it("names the app, screen, version and phone, and keeps the phone number out", () => {
    const sender = appSender(good)!;
    expect(sender).toMatchObject({ app: "traveller", route: "/app/traveller/booking-details", version: "0.1.3 (55)", os: "Android 14" });
    expect(sender.visitor).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(sender)).not.toContain(good.phone);
    expect(appSender({ ...good, app: "driver" })!.visitor).not.toBe(sender.visitor);
  });

  it("drops anything that is not a plain name", () => {
    expect(appSender({ ...good, screen: "Booking/NOL-8842?token=abc", os: "<b>x</b>", version: "{}", phone: "0712 345 678" })).toEqual({ app: "traveller", route: "/app/traveller", version: "unknown", os: null, visitor: null });
  });

  it("leaves browsers and unknown apps alone", () => {
    for (const app of [undefined, "", "toString", "admin"]) expect(appSender({ ...good, app })).toBeNull();
  });
});
