/**
 * Sorts the fixed fittings of a monthly home by what they are for. Items the
 * owner form offers are named here; anything else is placed by its words, and
 * what fits nowhere goes to "Other", so nothing listed is ever lost.
 */
export type FeatureGroup = "Kitchen" | "Rooms and spaces" | "Fittings" | "Bathroom" | "Water, power and internet" | "Security" | "Outside and around" | "Other";
export type FeatureList = Array<{ group: FeatureGroup; items: string[] }>;

const NAMED: Array<[FeatureGroup, string[]]> = [
  ["Kitchen", ["Private kitchen", "Kitchenette", "Shared kitchen", "Cooking allowed", "Kitchen cupboards", "Sink and worktop"]],
  ["Rooms and spaces", ["Sitting room", "Dining area", "Balcony", "Store room", "Laundry area", "Servant quarter (DSQ)", "Private entrance", "Garden or courtyard", "Barbecue area"]],
  ["Fittings", ["Built-in wardrobes", "Curtain rails", "Air conditioning", "Ceiling fans", "Water heater"]],
  ["Bathroom", []],
  ["Water, power and internet", ["Running water", "Water tank", "Borehole", "Own water meter", "Own LUKU meter", "Backup generator", "Solar power", "Fibre internet ready"]],
  ["Security", ["Gated compound", "CCTV", "Burglar bars", "Electric fence", "Alarm system", "Security guard"]],
  ["Outside and around", ["All-weather road", "Near public transport", "Near shops", "Rubbish collection", "Parking"]],
  ["Other", []],
];
const BY_NAME = new Map(NAMED.flatMap(([group, items]) => items.map((item) => [item.toLowerCase(), group] as const)));
const BY_WORDS: Array<[RegExp, FeatureGroup]> = [
  [/kitchen|cook|stove|oven|fridge|refrigerator|freezer|microwave|kettle|dishes/i, "Kitchen"],
  [/water|borehole|power|luku|generator|solar|wi-?fi|internet|fib(re|er)|meter/i, "Water, power and internet"],
  [/guard|security|cctv|camera|alarm|fence|burglar|gate/i, "Security"],
  [/^near |road|parking|rubbish/i, "Outside and around"],
  [/room|area|balcony|terrace|garden|entrance/i, "Rooms and spaces"],
  [/wardrobe|curtain|fan|air condition|heater|\bac\b/i, "Fittings"],
];
const groupOf = (item: string): FeatureGroup => BY_NAME.get(item.trim().toLowerCase()) ?? BY_WORDS.find(([match]) => match.test(item))?.[1] ?? "Other";

type Listed = { fixed: string[]; bathroom: string[] };
const listed = (home: Listed) => {
  const all = [...home.fixed.map((item) => ({ item, group: groupOf(item) })), ...home.bathroom.map((item) => ({ item, group: "Bathroom" as FeatureGroup }))];
  return new Map(all.map((entry) => [`${entry.group}:${entry.item.trim().toLowerCase()}`, entry]));
};
const sorted = (entries: Array<{ item: string; group: FeatureGroup }>): FeatureList =>
  NAMED.map(([group]) => ({ group, items: entries.filter((entry) => entry.group === group).map(({ item }) => item) })).filter(({ items }) => items.length > 0);

/** What every home has, said once, and what each one has beyond that. One home alone keeps its whole list. */
export function homeFeatures(homes: Listed[]): { shared: FeatureList; own: FeatureList[] } {
  const lists = homes.map(listed);
  const common = homes.length > 1 ? [...lists[0].keys()].filter((key) => lists.every((list) => list.has(key))) : [];
  // Two or three shared items do not deserve a list of their own.
  const shared = new Set(common.length >= 4 ? common : []);
  return { shared: sorted([...shared].map((key) => lists[0].get(key)!)), own: lists.map((list) => sorted([...list].filter(([key]) => !shared.has(key)).map(([, entry]) => entry))) };
}
