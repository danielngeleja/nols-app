import { describe, expect, it } from "vitest";
import { bookingReturn, passwordSetupLink } from "../lib/passwordSetupLink.js";

describe("the way back in a password email", () => {
  const next = "/public/booking/confirm?property=inn-1&checkIn=2027-02-06&checkOut=2027-02-08&adults=2&roomCode=SUITE";
  it("keeps the booking the guest was filling in", () => {
    expect(bookingReturn(next)).toBe(next);
    const link = new URL(passwordSetupLink("https://www.sample.test", "a".repeat(48), { next: bookingReturn(next) }));
    expect(link.searchParams.get("next")).toBe(next);
  });
  it("keeps a tour booking too", () => {
    expect(bookingReturn("/public/booking/tour-confirm?agentKey=op1&packageId=p1&travelers=4&x=1")).toBe("/public/booking/tour-confirm?agentKey=op1&packageId=p1&travelers=4");
    expect(bookingReturn("/public/booking/tour-confirm?agentKey=op1")).toBeUndefined();
  });
  it("keeps a group request, and the event it came from", () => {
    const back = `/public/group-stays?${new URLSearchParams({ returnTo: "/public/events/sample-run?city=moshi" })}`;
    expect(bookingReturn(back)).toBe(back);
    for (const plain of ["/public/group-stays", "/public/group-stays?returnTo=https://bad.test", "/public/group-stays?x=1"]) expect(bookingReturn(plain)).toBe("/public/group-stays");
    expect(bookingReturn("/public/group-stays-x")).toBeUndefined();
  });
  it("accepts nothing else, because anyone can ask for a password email", () => {
    for (const bad of [undefined, 5, "", "https://bad.test/public/booking/confirm?property=x", "//bad.test", "/public/booking/confirm", "/public/booking/confirm?checkIn=2027-02-06", "/public/booking/payment?invoiceId=1&accessToken=t", "/admin", `${next}&x=${"a".repeat(600)}`]) expect(bookingReturn(bad)).toBeUndefined();
    expect(bookingReturn("/public/booking/confirm?property=inn-1&agencyQuote=t&u=https://bad.test")).toBe("/public/booking/confirm?property=inn-1");
  });
});
