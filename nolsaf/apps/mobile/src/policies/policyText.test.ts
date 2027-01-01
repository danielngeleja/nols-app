import { describe, expect, it } from "vitest";

import { findClause, opensMatter, partName, type PolicyPart } from "./policyText";

const parts: PolicyPart[] = [
  { id: "a", num: "", title: "", lines: [{ kind: "summary", text: "Short." }] },
  { id: "b", num: "2", title: "Before", lines: [
    { kind: "text", text: "Opening." }, { kind: "head", num: "2.1", text: "Free" }, { kind: "text", text: "Within 24 hours." },
    { kind: "list", items: [{ mark: "a", text: "One" }] }, { kind: "clause", num: "2.1.1", text: "More" }, { kind: "clause", num: "2.10", text: "Ten" }
  ] }
];

describe("findClause", () => {
  it("takes a clause with its own words only", () => expect(findClause(parts, "2.1")).toMatchObject({ part: { id: "b" }, from: 1, to: 4 }));
  it("takes the last clause to the end", () => expect(findClause(parts, "2.10")).toMatchObject({ from: 5, to: 6 }));
  it("takes the opening of a part", () => expect(findClause(parts, "2")).toMatchObject({ from: 0, to: 1 }));
  it("knows when a clause is not there", () => expect(findClause(parts, "9.9")).toBeNull());
});

it("separates matters, not their sub-clauses, and names a part without a title", () => {
  expect([opensMatter({ kind: "head", num: "4A.3", text: "" }), opensMatter({ kind: "clause", num: "2.1.1", text: "" }), opensMatter({ kind: "text", text: "" })]).toEqual([true, false, false]);
  expect(partName(parts[0])).toBe("Overview");
});
