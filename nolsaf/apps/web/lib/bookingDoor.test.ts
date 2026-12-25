import { describe, expect, it } from "vitest";
import { daysFrom, doorInWords, doorState, keysInWords, keysOf, nextStep, nightsOf, stepWords, type Door, type DoorStay } from "./bookingDoor";

const NOW = Date.parse("2026-12-28T12:00:00Z");
const door = (owner: any[] = [], over: Partial<Door> = {}): Door => ({ guest: [], owner: owner.map((kind) => (typeof kind === "string" ? { kind, at: "2026-12-28T11:09:00Z" } : kind)), watched: true, need: null, ...over });
const stay = (over: Partial<DoorStay> = {}): DoorStay => ({ status: "CONFIRMED", checkIn: "2026-12-28T09:00:00Z", checkOut: "2026-12-30T07:00:00Z", door: door(), ...over });

describe("the door in words", () => {
  it("shows the last three keys", () => {
    expect(keysOf(door(["WRONG", "WRONG", "LOCKED", "IN", "OUT"]))).toEqual([false, false, true]);
    expect(keysOf(null)).toEqual([null, null, null]);
    expect(keysInWords(door(["WRONG", "IN"]))).toBe("1 did not work, 1 worked");
    expect(keysInWords(door())).toBe("No code tried");
  });
  it("says what happened", () => {
    const say = (over: Partial<DoorStay>) => doorInWords(stay(over), NOW);
    expect(say({ status: "CHECKED_IN", door: door(["WRONG", "WRONG", "IN"]) })).toBe("In the room, third try worked");
    expect(say({ status: "CHECKED_OUT", door: door(["IN", "OUT"], { watched: false }) })).toBe("Left");
    expect(say({ status: "CHECKED_IN", door: door([{ kind: "IN", at: null, by: "NOLSAF" }]) })).toBe("In the room");
    expect(say({})).toBe("Due today");
    expect(say({ checkIn: "2026-12-30T09:00:00Z", door: door(["EARLY"]) })).toBe("Arrives in 2 days, tried too early");
    expect(say({ checkIn: "2026-12-27T09:00:00Z", door: door([], { need: "NO_TRY" }) })).toBe("Due yesterday, no code entered");
    expect(say({ status: "NEW", attemptState: "EXPIRED_UNPAID" })).toBe("Not paid, the time ran out");
  });
  it("opens the door only for a guest who went in", () => {
    expect(doorState(stay({ status: "CHECKED_IN", door: door(["IN"]) }), NOW)).toEqual({ open: true, says: "In since 28 Dec, 14:09" });
    expect(doorState(stay({ door: door(["READY"]) }), NOW).open).toBe(false);
    expect(doorState(stay({ door: door(["WRONG"]) }), NOW).says).toBe("Still closed");
    expect(doorState(stay({ checkIn: "2026-12-30T09:00:00Z" }), NOW).says).toBe("Opens 30 Dec");
  });
  it("offers one next step, or none", () => {
    expect(nextStep(stay())).toBeNull();
    expect(nextStep(stay({ door: door([], { need: "NO_TRY" }) }))?.call).toBe("guest");
    expect(nextStep(stay({ door: door([], { need: "PAYMENT" }) }))?.href).toBe("/admin/payment-cases");
    expect(nextStep(stay({ status: "NEW", attemptState: "AWAITING_PAYMENT" }))).toBeNull();
  });
  it("counts days by East African time", () => {
    expect(daysFrom("2026-12-28T21:30:00Z", NOW)).toBe(1);
    expect(nightsOf(stay())).toBe(2);
    expect(stepWords({ kind: "IN", at: null })).toBe("Checked in");
  });
});
