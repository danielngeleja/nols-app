export type TripScene = "savannah" | "mountain" | "sea" | "city" | "hills";

// The first that fits wins: a climb of Kilimanjaro that starts in a town is still a climb.
const WORDS: Array<[TripScene, RegExp]> = [
  ["mountain", /kilimanjaro|\bmeru\b|lengai|usambara|uluguru|udzungwa|climb|trek|hik(e|ing)|mountain|summit/i],
  ["sea", /zanzibar|pemba|mafia|beach|island|ocean|\bsea\b|dhow|snorkel|diving|marine|bagamoyo/i],
  ["savannah", /serengeti|ngorongoro|tarangire|manyara|mikumi|ruaha|nyerere|selous|katavi|mkomazi|safari|wildlife|game drive|national park/i],
  ["city", /dar es salaam|dodoma|arusha|mwanza|city|town|museum|heritage|cultur|food|nightlife/i]
];
/** The landscape drawn for a trip, from where it goes, then its name, then its kind. */
export function tripScene(trip: { destination?: string | null; title?: string | null; category?: string | null }): TripScene {
  for (const text of [trip.destination, trip.title, trip.category]) {
    const found = text ? WORDS.find(([, words]) => words.test(text)) : undefined;
    if (found) return found[0];
  }
  return "hills";
}
