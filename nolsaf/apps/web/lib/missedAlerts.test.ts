import { expect, it } from "vitest";
import { missedAlerts } from "./missedAlerts";

it("tells only what came after the last look, oldest first", () => {
  expect(missedAlerts([{ id: 9 }, { id: 8 }], null)).toEqual({ newest: 9, missed: [] });
  expect(missedAlerts([{ id: 11 }, { id: 10 }, { id: 9 }], 9)).toEqual({ newest: 11, missed: [{ id: 10 }, { id: 11 }] });
  expect(missedAlerts([], 11)).toEqual({ newest: 11, missed: [] });
  expect(missedAlerts([{ id: 1 }], 0).missed).toHaveLength(1);
});
