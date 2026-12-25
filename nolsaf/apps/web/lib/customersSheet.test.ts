import { describe, expect, it } from "vitest";
import { customerMark, customerName, givenName, servicesOf, stayStates, type CustomerRow } from "./customersSheet";

const row = (over: Partial<CustomerRow> = {}): CustomerRow => ({ id: 1, name: "Asha", email: null, phone: null, createdAt: "2026-01-01", emailVerifiedAt: null, phoneVerifiedAt: null, twoFactorEnabled: false, ...over });
describe("a customer in the list", () => {
  it("says the name that is known, and never a deleted one", () => {
    expect([customerName(row({ name: " ", email: "a@example.com" })), customerName(row({ deleted: true })), customerName(row({ name: null }))]).toEqual(["a@example.com", "Deleted customer", "Name not set"]);
  });
  it("tidies capitals and never takes a phone number for a name", () => {
    expect([givenName(row({ name: "JANE DOE-SMITH" })), givenName(row({ name: "Jane McDoe" })), givenName(row({ name: null, phone: "+255700000001" }))]).toEqual(["Jane Doe-Smith", "Jane McDoe", null]);
  });
  it("marks suspended before missing details", () => {
    expect([customerMark(row({ isDisabled: true, registrationStatus: "INCOMPLETE" })), customerMark(row({ registrationStatus: "INCOMPLETE" })), customerMark(row())]).toEqual(["Suspended", "Details missing", null]);
  });
  it("counts stays booked by phone number, and only services used", () => {
    expect(servicesOf(row({ bookingCount: 5, activityCounts: { accommodationBookings: 1, tourBookings: 2, groupBookings: 0, transportBookings: 0 } }))).toEqual([["stays", 3], ["tours", 2]]);
  });
  it("loses no stay, even one with a new status", () => {
    expect(stayStates({ NEW: 4, CHECKED_OUT: 2, SOMETHING: 1 }).reduce((sum, s) => sum + s.count, 0)).toBe(7);
  });
});
