import { afterEach, describe, expect, it } from "vitest";
import { countPeople, inRegion, inSmsHours, inboxRow, messageBinding, newStopCode, placeFor, smsParts, smsRefusal, smsSample, STOP_CODE, type Person } from "./userMessages.js";

const person = (role: string, prefs: object | null = null, more: Partial<Person> = {}): Person => ({ id: 1, role, phone: "0712345678", notificationPrefs: prefs, ...more });
const both = (kind: "NOTICE" | "GREETING" | "OFFER") => ({ kind, inApp: true, sms: true, region: null });

describe("who may receive what", () => {
  it("gives a notice to everyone, even after Stop", () => {
    expect(smsRefusal(person("CUSTOMER", { greetings: false, promotions: false }), "NOTICE")).toBeNull();
  });
  it("greets guests by SMS only when they said yes, and always in the app", () => {
    expect(placeFor(person("CUSTOMER"), both("GREETING"))).toMatchObject({ inApp: true, phone: null, reason: "NOT_AGREED" });
    expect(placeFor(person("CUSTOMER", { promotions: true }), both("GREETING"))).toMatchObject({ phone: "+255712345678", reason: null });
  });
  it("greets partners by SMS until they stop it", () => {
    for (const role of ["OWNER", "DRIVER", "AGENT", "SALES_EXECUTIVE"]) {
      expect(placeFor(person(role), both("GREETING"))?.phone).toBe("+255712345678");
      expect(placeFor(person(role, { greetings: false }), both("GREETING"))).toMatchObject({ inApp: true, phone: null, reason: "STOPPED" });
    }
  });
  it("shows an offer only to those who said yes, in the app too", () => {
    expect(placeFor(person("OWNER"), both("OFFER"))).toMatchObject({ inApp: false, phone: null, reason: "NOT_AGREED" });
    expect(placeFor(person("OWNER", { promotions: true }), both("OFFER"))).toMatchObject({ inApp: true, reason: null });
  });
  it("never reaches admins or unknown roles", () => {
    expect(placeFor(person("ADMIN"), both("NOTICE"))).toBeNull();
  });
  it("keeps a person without a phone in the app", () => {
    expect(placeFor(person("OWNER", null, { phone: null }), both("NOTICE"))).toMatchObject({ inApp: true, phone: null, reason: "NO_PHONE" });
  });
  it("reads an operator's areas in either shape", () => {
    expect(inRegion(person("AGENT", null, { agentProfile: { areasOfOperation: ["Arusha "] } } as any), "arusha")).toBe(true);
    expect(inRegion(person("AGENT", null, { agentProfile: { areasOfOperation: [{ region: "Mwanza" }] } } as any), "Arusha")).toBe(false);
    expect(inRegion(person("OWNER"), "Arusha")).toBe(true);
  });
  it("counts one phone once and says who is left out", () => {
    const count = countPeople([person("OWNER"), person("DRIVER"), person("CUSTOMER", null, { phone: "+255755000111" })], { kind: "GREETING", inApp: false, sms: true, region: null });
    expect(count).toMatchObject({ people: 2, inApp: 0, sms: 1, left: { NOT_AGREED: 1 } });
  });
});

describe("the SMS", () => {
  afterEach(() => { delete process.env.FRONTEND_URL; });
  it("says how to stop in an offer only", () => {
    process.env.FRONTEND_URL = "https://www.nolsaf.com,https://other";
    expect(smsSample("Heri ya Mwaka Mpya", "GREETING")).toBe("Heri ya Mwaka Mpya");
    expect(smsSample("Punguzo", "OFFER")).toBe("Punguzo Acha/Stop: nolsaf.com/stop/aaaaaaaaaa");
    expect(smsSample("Sera", "NOTICE")).toBe("Sera");
  });
  it("counts what one text is charged as", () => {
    expect(smsParts("a".repeat(160)).parts).toBe(1);
    expect(smsParts("a".repeat(161)).parts).toBe(2);
    expect(smsParts("🎉" + "a".repeat(69))).toMatchObject({ parts: 2, plain: false });
    expect(smsParts("")).toMatchObject({ parts: 0 });
  });
  it("only goes out from 08:00 to 20:00 EAT", () => {
    expect(inSmsHours(new Date("2027-01-01T04:59:00Z"))).toBe(false);
    expect(inSmsHours(new Date("2027-01-01T05:00:00Z"))).toBe(true);
    expect(inSmsHours(new Date("2027-01-01T17:00:00Z"))).toBe(false);
    expect(inSmsHours(new Date("2027-01-01T22:00:00Z"))).toBe(false);
  });
  it("makes stop codes that are never the same and easy to read", () => {
    const codes = Array.from({ length: 200 }, newStopCode);
    expect(new Set(codes).size).toBe(200);
    for (const code of codes) expect(code).toMatch(STOP_CODE);
  });
});

it("signs exactly this message", () => {
  const m = { reference: "um_1", kind: "NOTICE", title: "a", body: "b", smsText: null, inApp: true, groups: "OWNERS", region: null, activeDays: null, sendAt: new Date(0) };
  expect(messageBinding(m)).not.toBe(messageBinding({ ...m, groups: "OWNERS,GUESTS" }));
});

it("writes the inbox row where each group reads it", () => {
  const m = { reference: "um_1", kind: "GREETING", title: "a", body: "b" };
  expect(inboxRow(5, "OWNERS", m)).toMatchObject({ ownerId: 5, userId: 5, type: "system" });
  expect(inboxRow(5, "PARTNERS", m)).toMatchObject({ ownerId: null, type: "sales" });
  expect(inboxRow(5, "OPERATORS", m).meta).toMatchObject({ notificationKind: "admin_message", recipientRole: "AGENT" });
});
