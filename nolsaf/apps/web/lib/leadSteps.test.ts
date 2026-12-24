import { expect, it } from "vitest";
import { CALL_RESULTS, leadSteps } from "./leadSteps";

const now = Date.parse("2026-12-24T09:00:00Z"), at = (h: number) => new Date(now + h * 3_600_000).toISOString();
const did = (type: string, h: number) => ({ type, description: type, createdAt: at(h) });
const read = (lead: object) => leadSteps({ status: "NEW", nextFollowUpAt: at(40), visit: null, activities: [did("NOTE", -8)], ...lead }, now);

it("starts empty, and says when the call is due or late", () => {
  expect(read({}).map((s) => [s.done, Boolean(s.late)])).toEqual([[false, false], [false, false], [false, false]]);
  expect(read({})[0].note).toBe("Before 26 Dec, 04:00 EAT");
  expect(read({ nextFollowUpAt: at(-1) })[0]).toMatchObject({ late: true, note: "Was due 24 Dec, 11:00 EAT" });
});
it("ticks the call, then what came after it, then a visit NoLSAF accepted", () => {
  expect(read({ activities: [did("CALL", -2)] }).map((s) => s.done)).toEqual([true, false, false]);
  expect(read({ activities: [did("CALL", -1), did("CALL", -2)] }).map((s) => s.done)).toEqual([true, true, false]);
  expect(read({ visit: { verified: false, at: at(-1) } })[2]).toMatchObject({ done: false, note: "NoLSAF is checking it" });
  expect(read({ visit: { verified: true, at: at(-1) } })[2].done).toBe(true);
});
it("never ticks Called for a call nobody answered", () => {
  const silent = CALL_RESULTS.find((r) => r.key === "SILENT")!;
  expect(read({ activities: [did(silent.type, -1)] })[0].done).toBe(false);
});
