import { expect, it } from "vitest";
import { normalizeTourItinerary } from "./itinerary";
it("feeds the shared traveller itinerary from the approved partner timeline without losing descriptions", () => {
  const days = normalizeTourItinerary([{ day: 1, title: "Game Driving Serengeti", description: "Approved day overview", timeline: [{ time: "07:00-08:00", label: "Breakfast", description: "Breakfast at camp", experienceVibe: "Relaxed" }, { time: "09:00-10:00", label: "Game drive" }] }]);
  expect(days).toEqual([{ day: 1, title: "Game Driving Serengeti", description: "Approved day overview", events: [{ start: "07:00", end: "08:00", activity: "Breakfast", description: "Breakfast at camp", vibe: "Relaxed" }, { start: "09:00", end: "10:00", activity: "Game drive", vibe: "" }] }]);
});
it("uses structured traveller events when available", () => { expect(normalizeTourItinerary([{ day: 2, events: [{ startTime: "08:00", endTime: "09:00", activity: "Park transfer", difficulty: "Easy" }], timeline: "Old activity" }])[0].events).toEqual([{ start: "08:00", end: "09:00", activity: "Park transfer", vibe: "Easy" }]); });
it("supports legacy text timetables and retains unscheduled activities", () => { expect(normalizeTourItinerary([{ timeline: "07:00-08:00 - Breakfast\n09:00 - Game drive\nCampfire" }])[0].events).toEqual([{ start: "07:00", end: "08:00", activity: "Breakfast", vibe: "" }, { start: "09:00", end: "", activity: "Game drive", vibe: "" }, { start: "", end: "", activity: "Campfire", vibe: "" }]); });
it("does not fabricate itinerary activities when the approved data is absent", () => { expect(normalizeTourItinerary(undefined)).toEqual([]); expect(normalizeTourItinerary([null, {}])).toEqual([]); });
