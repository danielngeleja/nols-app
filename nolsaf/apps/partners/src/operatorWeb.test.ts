import { expect, it, vi } from "vitest";
vi.mock("react-native", () => ({ Platform: { OS: "android" }, Alert: { alert: vi.fn() }, Linking: { openURL: vi.fn() } }));
vi.mock("./lib/env", () => ({ env: { apiUrl: "http://localhost:4000", webUrl: "" } }));
import { operatorBookingWebUrl, operatorWebUrl } from "./operatorWeb";
it("links to the existing package editor on the emulator's localhost web server", () => {
  const target = new URL(operatorWebUrl("packages")); expect(target.origin).toBe("http://10.0.2.2:3000"); expect(target.pathname).toBe("/account/agent/profile"); expect(target.searchParams.get("view")).toBe("packages"); expect(target.searchParams.has("token")).toBe(false);
});
it("uses configured web origins and existing destinations without leaking credentials", () => {
  const options = { apiUrl: "https://api.example.test", webUrl: "https://partners.example.test", platform: "ios" as const };
  expect(operatorWebUrl("company", options)).toBe("https://partners.example.test/account/agent/profile#profile-company");
  expect(operatorWebUrl("claims", options)).toBe("https://partners.example.test/account/agent/revenues");
  expect(operatorWebUrl("bookings", options)).toBe("https://partners.example.test/account/agent/bookings");
  expect(() => operatorWebUrl("company", { ...options, webUrl: "https://name:secret@partners.example.test" })).toThrow();
});

it("opens the exact opaque booking rather than a generic booking list", () => {
  const ref = "tr_" + "a".repeat(22);
  expect(new URL(operatorBookingWebUrl(ref)).pathname).toBe(`/account/agent/tour-bookings/${ref}`);
  expect(() => operatorBookingWebUrl("42")).toThrow();
  expect(() => operatorBookingWebUrl("../another-account")).toThrow();
});
