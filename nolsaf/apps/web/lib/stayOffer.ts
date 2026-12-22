/**
 * What the place itself offers a nightly guest, by the kind of service. Only the
 * property's own services: what is inside a room belongs to that room, and is
 * shown with it.
 */
export type ServiceItem = { key: string; label: string; note?: string };
export type ServiceGroup = { key: GroupKey; title: string; items: ServiceItem[] };
type GroupKey = "food" | "leisure" | "practical" | "safety";

const GROUPS: Array<[GroupKey, string]> = [["food", "Food and drink"], ["leisure", "Leisure"], ["practical", "Practical"], ["safety", "Safety"]];

/** key, kind, name, and how owners write it. */
const SERVICES: Array<[string, GroupKey, string, RegExp]> = [
  ["restaurant", "food", "Restaurant", /^restaurant/i],
  ["bar", "food", "Bar", /^bar$/i],
  ["room-service", "food", "Room service", /^room service/i],
  ["chef", "food", "Private chef", /^private chef/i],
  ["pool", "leisure", "Pool", /^(swimming )?pool/i],
  ["sauna", "leisure", "Sauna", /^sauna/i],
  ["gym", "leisure", "Gym", /^gym/i],
  ["sports", "leisure", "Sports and games", /^sports/i],
  ["hall", "leisure", "Social hall", /^social hall/i],
  ["wifi", "practical", "Wi-Fi", /wi[ -]?fi/i],
  ["laundry", "practical", "Laundry", /^laundry/i],
  ["shop", "practical", "Shop on site", /^on-site shop/i],
  ["mall", "practical", "Mall nearby", /^nearby mall/i],
  ["security", "safety", "24h security", /24.?h(our)?s?.*(security|guard)/i],
  ["first-aid", "safety", "First aid", /^first aid/i],
  ["fire", "safety", "Fire extinguisher", /fire extinguisher/i],
];
/** Services not named above still show, under Safety or Practical. */
const SAFETY = /security|guard|first aid|fire|smoke|alarm|cctv|emergency/i;

/** A kind with nothing to offer is left out. */
export function stayServices({ included, available }: { included: string[]; available: string[] }): ServiceGroup[] {
  const services = [...included, ...available].map((item) => item.trim()).filter(Boolean);
  const found = new Map<string, ServiceItem & { group: GroupKey }>();
  const add = (group: GroupKey, key: string, label: string, note?: string) => {
    if (!found.has(key)) found.set(key, { group, key, label, ...(note ? { note } : {}) });
  };
  const isParking = (item: string) => /\bparking\b/i.test(item), isBreakfast = (item: string) => /breakfast/i.test(item);

  const parking = services.find((item) => isParking(item) && !/^no /i.test(item));
  if (parking) {
    const fee = Number(parking.match(/(?:TZS\s*|\()([\d,]+)/i)?.[1]?.replace(/,/g, "")) || 0;
    const month = /a month|each month/i.test(parking);
    const free = included.some((item) => item.trim() === parking) || /^free/i.test(parking);
    add("practical", "parking", "Parking", free ? "free" : fee ? `TSh ${fee.toLocaleString("en-US")}${month ? " a month" : ""}` : month || /paid/i.test(parking) ? "costs extra" : undefined);
  }
  const breakfast = services.filter(isBreakfast);
  if (breakfast.length) add("food", "breakfast", "Breakfast", breakfast.some((item) => /included/i.test(item)) ? "included" : undefined);
  for (const [key, group, label, match] of SERVICES) if (services.some((item) => match.test(item))) add(group, key, label);
  for (const item of services) {
    if (isParking(item) || isBreakfast(item) || SERVICES.some(([, , , match]) => match.test(item))) continue;
    add(SAFETY.test(item) ? "safety" : "practical", `other:${item.toLowerCase()}`, item);
  }
  return GROUPS.flatMap(([key, title]) => {
    const items = [...found.values()].filter((item) => item.group === key).map(({ group: _group, ...item }) => item);
    return items.length ? [{ key, title, items }] : [];
  });
}

/**
 * A description as short blocks to read one at a time. The owner's own line breaks are
 * kept; a long run of text is parted between sentences, never inside one.
 */
export function textBlocks(text: unknown, most = 180): string[] {
  const blocks: string[] = [];
  for (const line of String(text ?? "").split(/\n+/)) {
    const clean = line.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    let block = "";
    for (const sentence of clean.replace(/([a-z0-9)]{3}[.!?]["'”’]?) (?=["'“‘]?[A-Z])/g, "$1\n").split("\n")) {
      if (block && block.length + sentence.length > most) { blocks.push(block); block = ""; }
      block = block ? `${block} ${sentence}` : sentence;
    }
    if (block) blocks.push(block);
  }
  return blocks;
}
