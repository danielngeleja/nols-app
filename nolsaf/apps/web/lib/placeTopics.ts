/* What a place offers, sorted by the question a tenant asks. */
export const PLACE_TOPICS = ["relax", "rooms", "bath", "supply", "safety", "services", "arrive"] as const;
export type PlaceTopic = (typeof PLACE_TOPICS)[number];

const BY_WORD: Array<[PlaceTopic, RegExp]> = [
  ["services", /(cleaning|laundry) service|on-site shop|rubbish/i],
  ["arrive", /parking|road|transport|^near /i],
  ["relax", /pool|gym|sauna|social hall|play area|sports|garden|courtyard|balcony|terrace|patio|barbecue|outdoor/i],
  ["safety", /guard|gated|burglar|fence|cctv|camera|alarm|first aid|extinguisher|smoke|security|\bsafe\b|\block/i],
  ["supply", /water|borehole|meter|luku|generator|solar|power|wi-?fi|internet|fib(re|er)/i],
];
/** `bath` names the items the owner ticked as the bathroom's. */
export const placeTopic = (item: string, bath: ReadonlySet<string>): PlaceTopic => bath.has(item) ? "bath" : BY_WORD.find(([, match]) => match.test(item))?.[0] ?? "rooms";
