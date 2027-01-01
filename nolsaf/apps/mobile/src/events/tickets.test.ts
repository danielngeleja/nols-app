import { describe, expect, it } from "vitest";

import { orderIn, roadStop, savedBeside, type SavedTickets, spoken, type Ticket, ticketEnd, withSaved } from "./tickets";

const order = "a".repeat(32), other = "b".repeat(32), now = Date.parse("2027-02-20T00:00:00Z");
const ticket: Ticket = { code: "KJ7P2M9QWERT", name: "Asha Juma", shirt: "M", state: "VALID", why: null, reference: null, qr: "data:x" };
const saved = (key: string, checkOut: string, tickets = [ticket], calledOff: string | null = null): SavedTickets => ({
  order: key, at: now, page: { event: { title: "Race", dates: "", organiser: null, slug: null, calledOff }, stay: { title: "Lodge", area: "", checkIn: checkOut, checkOut, cancelled: false }, mine: true, fee: 1, shirts: [], returnUntil: null, nameUntil: null, tickets }
});

describe("tickets on the phone", () => {
  it("opens only our own tickets link", () => {
    expect(orderIn(`/public/entries/${order}`)).toBe(order);
    expect(orderIn(`https://elsewhere.example/public/entries/${order}`)).toBeNull();
    expect(orderIn(`/public/entries/../${order}`)).toBeNull();
    expect(orderIn(null)).toBeNull();
  });
  it("reads a code out in fours", () => expect(spoken(ticket.code)).toBe("KJ7P 2M9Q WERT"));
  it("knows the stop on the road", () => {
    const at = (today: string, starts: string | null = "2027-02-21") => roadStop(today, "2027-02-20", starts, starts && "2027-02-22");
    expect([at("2026-12-31"), at("2027-02-20"), at("2027-02-21"), at("2027-02-22"), at("2027-02-23")]).toEqual([0, 1, 2, 2, 3]);
    expect([at("2026-12-31", null), at("2027-02-23", null)]).toEqual([0, 1]);
  });
  it("says where the money is", () => {
    expect(ticketEnd({ ...ticket, state: "OWED", why: "GUEST" }, "TSh 45,000")).toEqual({ title: "TSh 45,000 is coming back", note: "You gave this entry back." });
    expect(ticketEnd({ ...ticket, state: "REFUNDED", why: "STAY", reference: "R1" }, "TSh 45,000").note).toContain("Reference R1.");
    expect(ticketEnd({ ...ticket, state: "OWED", why: "CHARGEBACK", reference: "R1" }, "TSh 45,000")).toEqual({ title: "Not paid", note: "The bank took the payment back." });
  });
  it("keeps one copy of each order and drops those long over", () => {
    const all = withSaved([saved(order, "2027-02-22"), saved(other, "2027-01-02")], saved(order, "2027-02-23"), now);
    expect(all.map((s) => [s.order, s.page.stay.checkOut])).toEqual([[order, "2027-02-23"]]);
  });
  it("shows a saved ticket no stay on the list shows", () => {
    const all = [saved(order, "2027-02-22"), saved(other, "2027-02-22")];
    expect(savedBeside(all, [`/public/entries/${order}`]).map((s) => s.order)).toEqual([other]);
    expect(savedBeside([saved(other, "2027-02-22", [{ ...ticket, state: "OWED" }]), saved(order, "2027-02-22", [ticket], "Off")], [])).toEqual([]);
  });
});
