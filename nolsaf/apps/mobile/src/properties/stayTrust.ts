export type TrustTopic = "details" | "location" | "photos" | "rooms" | "host";
export type TrustCheck = { topic: TrustTopic; label: string; text: string };

const LABELS: Record<TrustTopic, string> = { details: "Details", location: "Location", photos: "Photos", rooms: "Rooms", host: "Host" };
/** First match wins, so "Photos and stay information" is about photos. */
const WORDS: Array<[RegExp, TrustTopic]> = [
  [/photo|image|picture/i, "photos"],
  [/location|map|address|on-?site/i, "location"],
  [/\bhost|owner|identity/i, "host"],
  [/room|amenit|bed|facilit/i, "rooms"]
];

/** The API's own checks, used when a stay has no list of its own. Reviews, not visits. */
export const STANDARD_CHECKS = [
  "Property details reviewed", "Location and listing information checked", "Photos and stay information reviewed", "Host listing approved"
];

/** The recorded checks, one stop per subject: two about photos share the photo stop. */
export function trustChecks(checklist: readonly string[] | null | undefined): TrustCheck[] {
  const recorded = (checklist ?? []).map((item) => item.trim()).filter(Boolean);
  const stops: TrustCheck[] = [];
  for (const item of recorded.length ? recorded : STANDARD_CHECKS) {
    const topic = WORDS.find(([words]) => words.test(item))?.[1] ?? "details";
    const text = /[.!?]$/.test(item) ? item : `${item}.`;
    const stop = stops.find((row) => row.topic === topic);
    if (!stop) stops.push({ topic, label: LABELS[topic], text });
    else if (!stop.text.includes(text)) stop.text += ` ${text}`;
  }
  return stops;
}
