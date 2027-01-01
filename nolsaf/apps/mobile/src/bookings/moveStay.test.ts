import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/apiClient", () => ({ apiRequest: vi.fn() }));
import { kmAway, type MovePlace, moveReach, moveWait, moveWaits, sortPlaces, type StayMove } from "./moveStay";

const place = (key: string, km: number, refund: number) => ({ key, km, refund }) as MovePlace;
const open = (stage: string) => ({ stage }) as StayMove;

describe("moving a stay", () => {
  it("looks again only while somebody else has to answer", () => {
    expect(["ASKING", "DISPUTED", "NEW_HOST", "READY"].every((stage) => moveWaits(open(stage)))).toBe(true);
    expect(["NONE", "CHOOSE", "OFFERED", "REFUND"].some((stage) => moveWaits(open(stage)))).toBe(false);
    expect(moveWaits(null)).toBe(false);
  });
  it("only walks forward on the way to a new place", () => {
    const way = (["ASKING", "CHOOSE", "OFFERED", "NEW_HOST", "READY", "DONE"] as const).map(moveReach);
    expect(way).toEqual([...way].sort((a, b) => a - b));
    expect(way[0]).toBe(0);
    expect(way[5]).toBe(1);
  });
  it("says until when a host may answer, in East Africa Time", () => {
    const now = Date.parse("2026-12-31T09:00:00Z");
    expect(moveWait("2026-12-31T09:15:00Z", now)).toEqual({ late: false, by: "12:15 EAT", left: "15 min left" });
    expect(moveWait("2026-12-31T11:00:00Z", now)?.left).toBe("2 h left");
    expect(moveWait("2026-12-31T10:20:00Z", now)?.left).toBe("1 h 20 min left");
    expect(moveWait("2026-12-31T08:59:00Z", now)).toMatchObject({ late: true, left: "" });
    expect(moveWait(null, now)).toBeNull();
  });
  it("keeps our order unless the guest asks for another", () => {
    const places = [place("a", 3, 0), place("b", 1, 5000), place("c", 2, 9000)];
    expect(sortPlaces(places, "best")).toBe(places);
    expect(sortPlaces(places, "near").map(({ key }) => key)).toEqual(["b", "c", "a"]);
    expect(sortPlaces(places, "back").map(({ key }) => key)).toEqual(["c", "b", "a"]);
    expect(places[0].key).toBe("a");
  });
  it("names a very short way", () => {
    expect(kmAway(0.04)).toBe("Next door");
    expect(kmAway(2.44)).toBe("2.4 km away");
  });
});
