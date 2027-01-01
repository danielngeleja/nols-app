"use client";

import { isParkingAmenity } from "@/lib/ownerServices";
import { Bath, BellRing, BriefcaseMedical, Car, ChevronDown, ConciergeBell, Dumbbell, FireExtinguisher, Heater, House, PartyPopper, PlugZap, ScanFace, ShieldCheck, ShieldUser, Sparkles, Store, ToyBrick, Trees, Volleyball, WashingMachine, Waves, Wifi, type LucideIcon } from "lucide-react";
import { useState } from "react";
import ItemIcons from "@/components/longStay/ItemIcons";
import PlaceScene from "@/components/longStay/PlaceScene";
import { furnishingKind, homeLists } from "@/lib/furnishingView";
import { floorWords, type FloorAnswer } from "@/lib/unitFloors";
import { toMiddle } from "@/lib/toMiddle";
import { homeRooms, type HomeSource } from "@/lib/homeRooms";
import { PLACE_TOPICS, placeTopic, type PlaceTopic } from "@/lib/placeTopics";
import { layoutOf } from "./LongStayHomeLayout";
import css from "./property-offerings.module.css";

type Unit = {
  roomType: string;
  roomCode?: string;
  amenities: string[];
  bathItems: string[];
} & Partial<Pick<Parameters<typeof layoutOf>[0], "supply" | "bookingMode">> & Pick<HomeSource, "bedrooms" | "bedsSummary" | "bathPrivate"> & { unitStyle?: string | null; floors?: FloorAnswer };

/** Each shared thing with the other ways owners write it. */
const SHARED = [
  ["Swimming pool", "Pool"], ["Gym"], ["Sauna"], ["Social hall"],
  ["On-site shop"], ["Children’s play area"], ["Sports court", "Sports & games", "Sports and games"], ["Wi-Fi", "Wifi"],
  ["Air conditioning"], ["24-hour guard", "24h security", "Guard on duty, 24 hours", "Security guard"], ["Cleaning service"], ["Laundry service", "Laundry"],
  ["First aid kit", "First aid"], ["Fire extinguisher"], ["CCTV", "Security cameras", "CCTV cameras"], ["Smoke detector", "Smoke alarm"],
  ["Gated compound"], ["Burglar bars"], ["Electric fence"], ["Alarm system"],
];

function amenityKey(value: string) {
  if (isParkingAmenity(value)) return "parking";
  return value.trim().toLowerCase().replace(/,\s+in the rent$/, "").replace(/\b(free|included|inclusive|complimentary)\b/g, "").replace(/[^\p{L}\p{N}]/gu, "");
}

function uniqueItems(items: string[], seen = new Set<string>()) {
  return items.filter((item) => {
    const key = amenityKey(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function sharedItems(included: string[], available: string[], propertyKeys: Set<string>): string[] {
  const includedParking = included.find(isParkingAmenity);
  const parking = includedParking ?? available.find(isParkingAmenity);
  const items: string[] = [];
  if (parking) {
    const paid = /^paid parking(?: \(([\d,.]+) TZS\))?$/i.exec(parking);
    const label = includedParking
      ? `${parking.replace(/^free /i, "").replace(/, in the rent$/i, "").replace(/^./, (first) => first.toUpperCase())}, included in rent`
      : paid ? `Parking, ${paid[1] ? `TSh ${paid[1]} a month` : "extra each month"}` : parking;
    items.push(label);
    propertyKeys.add("parking");
  }

  const declaredKeys = new Set([...included, ...available].map(amenityKey));
  for (const [label, ...aliases] of SHARED) {
    const keys = [label, ...aliases].map(amenityKey);
    if (!keys.some((key) => declaredKeys.has(key))) continue;
    keys.forEach((key) => propertyKeys.add(key));
    items.push(label);
  }
  return items;
}

const PICTURES: Record<string, LucideIcon> = {
  "Swimming pool": Waves, Gym: Dumbbell, Sauna: Heater, "Social hall": PartyPopper, "On-site shop": Store, "Children’s play area": ToyBrick, "Sports court": Volleyball,
  "Wi-Fi": Wifi, "24-hour guard": ShieldUser, "Cleaning service": Sparkles, "Laundry service": WashingMachine,
  "First aid kit": BriefcaseMedical, "Fire extinguisher": FireExtinguisher, "Smoke detector": BellRing, Bathtub: Bath, "Fitted mirror": ScanFace,
};
const TOPICS: Record<PlaceTopic, { name: string; Icon: LucideIcon }> = {
  relax: { name: "Relax", Icon: Trees }, rooms: { name: "Rooms", Icon: House }, bath: { name: "Bath", Icon: Bath }, supply: { name: "Utilities", Icon: PlugZap },
  safety: { name: "Safety", Icon: ShieldCheck }, services: { name: "Services", Icon: ConciergeBell }, arrive: { name: "Access", Icon: Car },
};
const Things = ({ items }: { items: string[] }) => <ItemIcons wide items={items} pictures={{ ...PICTURES, ...Object.fromEntries(items.filter((item) => /parking/i.test(item)).map((item) => [item, Car])) }} />;

function floorNote({ bookingMode, unitStyle, floors }: Unit, total: number): string | undefined {
  if (total < 2) return undefined;
  if (floors?.floors.length === 1) return `${floorWords(floors.floors)}, in a building with ${total} floors.`;
  if (floors?.floors.length && !floors.whole) return `Homes like this are on the ${floorWords(floors.floors).replace(/^G/, "g")}.`;
  return bookingMode === "ENTIRE_UNIT" && unitStyle !== "UNIT" ? undefined : `The building has ${total} floors. Ask NoLSAF which one this home is on.`;
}

export default function PropertyOfferings({ included, available, units, furnishing, bathrooms, floors }: {
  included: string[];
  available: string[];
  units: Unit[];
  furnishing?: string | null;
  /** Known only when the whole listing is one home. */
  bathrooms?: number | null;
  floors?: number | null;
}) {
  const [picked, setPicked] = useState<PlaceTopic | null>(null);
  const sharedKeys = new Set<string>();
  const shared = sharedItems(included, available, sharedKeys);
  const kind = furnishingKind(furnishing);
  const own = units.map((unit) => {
    // Furniture and fittings are already pictured in the home above.
    const drawn = kind ? homeLists(layoutOf({ bookingMode: "ENTIRE_UNIT", ...unit }), kind.key).stays.map(amenityKey) : [];
    const seen = new Set(sharedKeys), bath = uniqueItems(unit.bathItems, seen);
    drawn.forEach((key) => seen.add(key));
    return { title: unit.roomType, code: unit.roomCode, bath, items: [...bath, ...uniqueItems(unit.amenities, seen)] };
  });
  // The picture holds what every home here has; what only some have is listed under their names.
  const every = (own[0]?.items ?? []).filter((item) => own.every(({ items }) => items.some((other) => amenityKey(other) === amenityKey(item))));
  const everyKeys = new Set(every.map(amenityKey)), bath = new Set(own[0]?.bath);
  const some = own.map((home) => ({ ...home, items: home.items.filter((item) => !everyKeys.has(amenityKey(item))) })).filter(({ items }) => items.length);
  const all = [...shared, ...every];
  if (!all.length && !some.length) return null;

  const byTopic: Partial<Record<PlaceTopic, string[]>> = {};
  for (const item of all) (byTopic[placeTopic(item, bath)] ??= []).push(item);
  const topics = PLACE_TOPICS.filter((topic) => byTopic[topic]);
  const shown = picked && byTopic[picked] ? picked : topics[0];
  const total = Math.max(1, Math.round(Number(floors) || 1));
  const homes = units.map((unit) => ({ title: unit.roomType, rooms: homeRooms(unit, furnishing, units.length === 1 ? bathrooms : null), at: unit.floors?.whole ? null : unit.floors?.floors[0] ?? null, note: floorNote(unit, total) })).filter(({ rooms }) => rooms.length);
  const house = units.length === 1 && units[0].bookingMode === "ENTIRE_UNIT" && units[0].unitStyle !== "UNIT" && homes[0]?.at == null;

  return (
    <section id="property-offers" aria-labelledby="property-offers-title" className={`stay-edge ${css.offers}`}>
      <h3 id="property-offers-title">What this place offers</h3>
      {homes.some(({ rooms }) => rooms.length > 1) || (all.length > 5 && topics.length > 1) ? (
        <>
          <PlaceScene items={byTopic} homes={homes} house={house} floors={total} on={picked} onPick={setPicked} />
          {topics.length > 1 ? <div className={css.topics} role="group" aria-label="Choose what to look at">
            {topics.map((topic) => {
              const { name, Icon } = TOPICS[topic];
              return <button key={topic} type="button" aria-pressed={topic === shown} aria-controls={`offers-${topic}`} onClick={(event) => { setPicked(topic); toMiddle(event.currentTarget); }}><i><Icon aria-hidden /><b>{byTopic[topic]!.length}</b></i><span>{name}</span></button>;
            })}
          </div> : null}
          {topics.map((topic) => <div key={topic} id={`offers-${topic}`} className={css.things} hidden={topic !== shown}><Things items={byTopic[topic]!} /></div>)}
        </>
      ) : all.length ? <div className={css.things}><Things items={all} /></div> : null}
      {some.map(({ title, items, code }, index) => (
        <details key={index}>
          <summary>{some.length === units.length && !all.length ? title : `More in ${title}`}{code && some.filter((entry) => entry.title === title).length > 1 ? <small>{code}</small> : null}<ChevronDown aria-hidden /></summary>
          <div className={css.things}><Things items={items} /></div>
        </details>
      ))}
    </section>
  );
}
