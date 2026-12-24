import { createHmac } from "node:crypto";

export const PHONE_APPS = { traveller: "Traveller app", driver: "Driver app", partners: "Partners app" } as const;
export type PhoneApp = keyof typeof PHONE_APPS;

export type AppSender = { app: PhoneApp; route: string; version: string; os: string | null; visitor: string | null };

const short = (value: unknown, allowed: RegExp) => (typeof value === "string" && allowed.test(value.trim()) ? value.trim() : null);

/**
 * Who sent a report from a phone app, or null when it came from a browser.
 * The phone sends a random number of its own, made only for these reports; it is
 * stored as a keyed digest, so it counts phones and names nobody.
 */
export function appSender(body: Record<string, unknown>): AppSender | null {
  const app = String(body.app ?? "") as PhoneApp;
  if (!Object.keys(PHONE_APPS).includes(app)) return null;
  // "BookingDetailsScreen" is written "booking-details": a screen name, never an address with an id.
  const screen = short(body.screen, /^[A-Za-z][A-Za-z -]{1,60}$/)?.replace(/Screen$/, "").replace(/([a-z])([A-Z])/g, "$1-$2").replace(/[ -]+/g, "-").toLowerCase();
  const phone = short(body.phone, /^[a-z0-9]{12,40}$/), secret = process.env.JWT_SECRET;
  return {
    app,
    route: `/app/${app}${screen ? `/${screen}` : ""}`,
    version: short(body.version, /^[\w.() -]{1,40}$/) ?? "unknown",
    os: short(body.os, /^[\w. ]{2,40}$/),
    visitor: phone && secret ? createHmac("sha256", secret).update(`observability-phone|${app}|${phone}`).digest("hex").slice(0, 16) : null,
  };
}
