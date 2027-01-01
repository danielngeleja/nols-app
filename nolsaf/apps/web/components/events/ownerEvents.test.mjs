import test from "node:test";
import assert from "node:assert/strict";
import { bookingStanding, bookingStop, moneyStop } from "./ownerEvents.ts";

const now = Date.parse("2026-12-30T12:00:00Z"), at = (h) => new Date(now + h * 3_600_000).toISOString();
const booking = (over = {}) => ({ status: "CONFIRMED", startsAt: at(48), endsAt: at(56), paidAt: at(-90), checkoutExpiresAt: at(-80), claimDeadline: at(104), payoutStatus: "HELD", claims: [], transfers: [], ...over });
const ended = { startsAt: at(-10), endsAt: at(-2), claimDeadline: at(46) };
const pay = (status, kind = "OWNER_PAYOUT") => ({ reference: kind, kind, status, amount: 1 });

test("a booking moves from coming up to paid, and only asks the owner when it is their turn", () => {
  const stops = [
    [{}, "coming", "held"],
    [{ status: "PAYMENT_PENDING", paidAt: undefined, checkoutExpiresAt: at(1) }, "coming", null],
    [{ status: "PAYMENT_PENDING", paidAt: undefined }, "closed", null],
    [ended, "confirm", "held"],
    [{ ...ended, ownerCompletedAt: at(-1) }, "checks", "held"],
    [{ ...ended, status: "COMPLETED" }, "checks", "held"],
    [{ ...ended, cancellationRequestedAt: at(-1) }, "checks", "held"],
    [{ ...ended, status: "COMPLETED", transfers: [pay("APPROVED")] }, "checks", "checking"],
    [{ ...ended, status: "COMPLETED", transfers: [pay("PAID"), pay("REVIEW", "DAMAGE_AWARD")] }, "checks", "checking"],
    // The client's refund still moving does not hold back what the owner already has.
    [{ ...ended, status: "COMPLETED", transfers: [pay("PAID"), pay("REVIEW", "DEPOSIT_REFUND")] }, "paid", "paid"],
    [{ status: "CANCELLED", transfers: [pay("PAID", "CANCELLATION_REFUND")] }, "closed", null],
  ];
  for (const [over, stop, money] of stops) {
    assert.equal(bookingStop(booking(over), now), stop, JSON.stringify(over));
    assert.equal(moneyStop(booking(over)), money, JSON.stringify(over));
  }
});

test("days are counted in East Africa, not on the device", () => {
  const late = Date.parse("2026-12-30T21:30:00Z"); // 00:30 on 31 December in EAT
  assert.equal(bookingStanding(booking({ startsAt: "2026-12-31T09:00:00Z", endsAt: "2026-12-31T17:00:00Z" }), late), "Today");
  assert.equal(bookingStanding(booking({ startsAt: "2026-12-31T21:00:00Z", endsAt: "2027-01-01T05:00:00Z" }), late), "Tomorrow");
});
