import { expect, test } from "vitest";
import { fullPhone, locks, story, when, type AdminProfile } from "./model";

const base = { me: { fullName: "A", email: "a@example.test", phone: "+255712345678", address: null, avatarUrl: null, createdAt: "2026-04-26", emailVerifiedAt: "2026-04-26", phoneVerifiedAt: "2026-04-26" }, signIn: { password: true, authenticator: false, twoKeys: false, keys: [{ id: "k", place: null, createdAt: "2026-04-26" }] }, sessions: [], events: [], work: { days: [], total: 0, recent: [] } } as AdminProfile;
const state = (data: AdminProfile) => Object.fromEntries(locks(data).map((one) => [one.key, one.state]));

test("an authenticator is a choice once a passkey exists, but one passkey needs a spare", () => {
  expect(state(base)).toMatchObject({ passkeys: "warn", authenticator: "quiet", email: "good", phone: "good" });
  expect(state({ ...base, signIn: { ...base.signIn, authenticator: true } })).toMatchObject({ passkeys: "good", authenticator: "good" });
  expect(state({ ...base, signIn: { ...base.signIn, authenticator: true, twoKeys: true } }).passkeys).toBe("warn");
  expect(state({ ...base, signIn: { ...base.signIn, keys: [] } })).toMatchObject({ passkeys: "warn", authenticator: "warn" });
});
test("a number without a country code is shown as a problem and completed when typed", () => {
  expect(state({ ...base, me: { ...base.me, phone: "712345678" } }).phone).toBe("warn");
  expect(["0712 345 678", "712345678", "255712345678", "+254 712 345678", "123"].map(fullPhone)).toEqual(["+255712345678", "+255712345678", "+255712345678", "+254712345678", null]);
});
test("the story skips sign-outs and marks refused sign-ins", () => {
  const out = story([{ what: "USER_LOGOUT", ok: true, device: null, at: "" }, { what: "USER_LOGIN", ok: false, device: null, at: "" }]);
  expect(out.map((one) => [one.said, one.hot])).toEqual([["Sign-in refused", true]]);
});
test("times are East African", () => {
  expect(when("2026-12-24T20:22:00Z", new Date("2026-12-24T20:50:00Z"))).toBe("Today, 23:22");
  expect(when("2026-12-23T20:22:00Z", new Date("2026-12-24T20:50:00Z"))).toBe("Yesterday, 23:22");
});
