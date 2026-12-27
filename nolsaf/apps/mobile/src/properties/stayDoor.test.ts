import { describe, expect, it } from "vitest";
import { TenantStay } from "./longStayApi";
import { stayDoor, summaryState } from "./stayDoor";

const stay = (over: Partial<TenantStay>): TenantStay => ({
  ref: "r", status: "OFFERED", home: null, confirmBy: null, contactsShared: false, otherParty: { name: null, phone: null }, cancelReason: null,
  offer: { moveInDate: "2027-01-05", termMonths: 6, endDate: "2027-07-05" }, money: null, lease: null, paymentDueAt: null, paidAt: null, receiptAmount: null,
  moveIn: { tenantConfirmedAt: null, landlordConfirmedAt: null, balanceMismatch: false }, events: [], ...over
});
const lease = { version: null, hash: "h", tenantAcceptedAt: null, landlordAcceptedAt: null };

describe("stay door", () => {
  it("opens one step at a time", () => {
    const at = (over: Partial<TenantStay>) => stayDoor(stay(over), "2027-01-01").step;
    expect(["OFFERED", "ACCEPTED", "AWAITING_PAYMENT", "RESERVED", "ACTIVE"].map((status) => at({ status }))).toEqual([0, 1, 2, 3, 4]);
  });

  it("does not ask for a signature twice", () => {
    expect(stayDoor(stay({ status: "ACCEPTED", lease }), "2027-01-01").title).toBe("The landlord said yes");
    expect(stayDoor(stay({ status: "ACCEPTED", lease: { ...lease, tenantAcceptedAt: "2027-01-01T08:00:00Z" } }), "2027-01-01").title).toBe("You signed");
  });

  it("speaks of the keys only on the day", () => {
    expect(stayDoor(stay({ status: "RESERVED" }), "2027-01-04").title).toBe("The home is held for you");
    expect(stayDoor(stay({ status: "RESERVED" }), "2027-01-05").title).toBe("Time to get your keys");
    expect(stayDoor(stay({ status: "MOVE_IN", moveIn: { tenantConfirmedAt: "x", landlordConfirmedAt: null, balanceMismatch: false } }), "2027-01-05").title).toBe("You have your keys");
  });

  it("never celebrates a booking that left the path", () => {
    for (const status of ["OVERDUE", "DISPUTED", "ENDED", "CANCELLED", "SOMETHING_NEW"]) {
      const door = stayDoor(stay({ status }), "2027-01-01");
      expect(door.step).toBeNull();
      expect(door.mood).not.toBe("home");
    }
    expect(stayDoor(stay({ status: "CANCELLED", cancelReason: "The landlord did not answer." }), "2027-01-01").words).toBe("The landlord did not answer.");
  });

  it("says what is yours to do, the same in the list as in the booking", () => {
    const item = { ref: "r", homeTitle: null, moveInDate: "2027-01-05", termMonths: 6, leaseSigned: null };
    const yours = (over: object) => stayDoor(summaryState({ ...item, status: "OFFERED", ...over }), "2027-01-05").yours;
    expect(yours({})).toBeNull();
    expect(yours({ status: "ACCEPTED", leaseSigned: { tenant: false, landlord: false } })).toBe("Read and sign");
    expect(yours({ status: "ACCEPTED", leaseSigned: { tenant: true, landlord: false } })).toBeNull();
    expect(yours({ status: "AWAITING_PAYMENT" })).toBe("Pay by card");
    expect(yours({ status: "MOVE_IN", needsHandover: true })).toBe("Get my keys");
    expect(yours({ status: "MOVE_IN", needsHandover: false })).toBeNull();
    expect(yours({ status: "DISPUTED", replyBy: "2027-01-06T00:00:00Z" })).toBe("Give your answer");
    expect(yours({ status: "ENDED" })).toBeNull();
  });
});
