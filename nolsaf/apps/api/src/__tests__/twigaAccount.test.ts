import { describe, expect, it } from "vitest";
import { ask } from "../lib/twiga";

/** Getting into an account and finding a booking code, in the words people use. */
const CASES: Record<string, string[]> = {
  "booking-code": ["where can i find my booking code?", "where is my booking code", "I lost my booking code", "how do i get my check-in code", "what is a booking code", "where is my code", "my booking reference", "namba yangu ya booking iko wapi"],
  "code-missing": ["i didnt receive my code", "I did not get the OTP", "I paid but got no code", "I did not get the code", "code has not arrived", "sijapata code"],
  "how-to-sign-in": ["how do i access my account", "how can i login", "where do i login", "How do I sign in?", "login", "naingiaje kwenye akaunti"],
  "forgot-password": ["i forgot my password", "reset password", "nimesahau password"],
  "account-login": ["I cannot sign in", "my account is locked", "how do i change my phone number"],
  "booked-without-account": ["i booked without an account", "I can't find my booking"],
  "delete-account": ["delete my account"],
  "booking-status": ["where is my booking", "how do i see my bookings", "track my booking"],
  "referrals": ["where is my referral code"],
  "signup": ["how do i create an account"],
  "how-to-book": ["how do I book a property?"],
  "cancellation-refund": ["how do i cancel my booking"],
};

describe("account help", () => {
  it.each(Object.entries(CASES).flatMap(([id, asked]) => asked.map((text) => [text, id])))("%s -> %s", (text, id) => {
    expect(ask(text).entryId).toBe(id);
  });
  it("gives the steps, and never asks for a password", () => {
    expect(ask("where is my booking code").text).toContain("My Bookings");
    expect(ask("i forgot my password").text).toContain("never ask");
  });
});
