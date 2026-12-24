import { describe, expect, it } from "vitest";
import { EMPTY, applicationFrom, checksOf, finished, toSend, type Application } from "./eventApplication";

const full: Application = {
  ...EMPTY, name: "City Marathon 2027", kind: "RACE", region: "Dar es Salaam", venue: "The Green, Oysterbay", point: { latitude: -6.75, longitude: 39.28 }, startsOn: "2027-01-02", organiser: "Run Dar", organiserContact: "0712 345 678", officialUrl: "citymarathon.co.tz",
  proofKind: "POSTER", tie: "ANNOUNCED", crowd: "TO_2000", guestsFrom: "REGIONS", nights: 2, ownStays: "BRING", sharePlan: "Running clubs",
};
const says = (form: Application, state: string, photo = true) => checksOf(form, photo, null).flat().filter((one) => one.state === state).map((one) => one.says);

describe("an event application", () => {
  it("is ready only when every part is answered", () => {
    expect(checksOf(full, true, null).every(finished)).toBe(true);
    expect(checksOf(EMPTY, false, null).some(finished)).toBe(false);
    expect(says(full, "todo", false)).toEqual(["Proof added"]);
    expect(says({ ...full, organiserContact: "call me" }, "todo")).toEqual(["Someone NoLSAF can call"]);
  });
  it("asks for a word about a hotel, except for a conference held in one", () => {
    const hotel = { ...full, venue: "Makamo Hotel", officialUrl: "www.makamohotel.co.tz" };
    expect(says(hotel, "todo")).toEqual(["The hotel explained"]);
    expect(says({ ...hotel, note: "The race starts at its gate" }, "todo")).toEqual([]);
    expect(says({ ...full, kind: "CONFERENCE", venue: "Makamo Hotel" }, "doubt")).toEqual([]);
  });
  it("does not ask for a pin before the date is known, and points out a far road", () => {
    expect(says({ ...full, known: false, expected: "2030", venue: "", point: null }, "todo")).toEqual([]);
    expect(checksOf(full, true, { road: { metres: 240 }, within: 100, mine: 0 })[0].at(-1)).toEqual({ says: "The pin is 240 m from a road", state: "doubt" });
  });
  it("fills the form again, asking only for what is never sent back", () => {
    const { point, ...rest } = full, again = applicationFrom({ name: full.name, startsOn: full.startsOn, endsOn: full.startsOn, expected: null }, { ...rest, ...point!, ownStaysNear: 0, note: null });
    expect(again).toEqual({ ...full, organiserContact: "" });
    expect(says(again, "todo", false)).toEqual(["Someone NoLSAF can call", "Proof added"]);
  });
  it("sends only what belongs to the choices made", () => {
    const sent = toSend({ ...full, proofUrl: "https://old.example" });
    expect(sent).toMatchObject({ latitude: -6.75, startsOn: "2027-01-02", officialUrl: "https://citymarathon.co.tz", proofUrl: "", declared: true });
    expect(sent).not.toHaveProperty("expected");
    expect(sent).not.toHaveProperty("point");
  });
});
