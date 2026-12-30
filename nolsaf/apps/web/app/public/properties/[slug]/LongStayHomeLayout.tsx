"use client";

import { Bath, BedDouble, Building2, Layers, Users } from "lucide-react";
import FurnishingLead from "@/components/longStay/FurnishingLead";
import HomeScene from "@/components/longStay/HomeScene";
import ItemIcons from "@/components/longStay/ItemIcons";
import RoomPlan, { type PlanRoom } from "@/components/longStay/RoomPlan";
import css from "@/components/longStay/furnishing.module.css";
import { furnishingKind, homeLists, mainItems } from "@/lib/furnishingView";
import { floorWords, type FloorAnswer } from "@/lib/unitFloors";
import type { suppliedItemsOf } from "@/lib/listingInventory";

type Home = {
  roomType: string;
  roomCode?: string;
  roomsCount: number | null;
  /** Monthly add-on: how many of these may be let by the month at once. */
  monthlyCount?: number;
  bookingMode: "ROOM" | "ENTIRE_UNIT";
  unitStyle: "UNIT" | null;
  floors?: FloorAnswer;
  bedrooms: Array<{ name: string; bedsSummary: string }>;
  bedsSummary: string;
  bathPrivate?: string;
  description: string;
  amenities: string[];
  bathItems: string[];
  /** What the owner said stays, as saved; the amenities beside it carry the items. */
  supply?: Pick<NonNullable<Parameters<typeof suppliedItemsOf>[0]>, "beds" | "bedrooms" | "tenantBrings">;
};

export function bedroomBedsLabel(summary: string): string {
  if (!summary || summary === "-") return "Beds not listed";
  return summary.split(",").map((part) => {
    const match = part.trim().match(/^(\d+)\s+(Twin|Full|Queen|King)$/i);
    if (!match) return part.trim();
    return `${match[1]} ${match[2].toLowerCase()} ${Number(match[1]) === 1 ? "bed" : "beds"}`;
  }).join(" · ");
}

export const layoutOf = (home: Pick<Home, "supply" | "bookingMode" | "amenities">) => ({ ...home.supply, bookingMode: home.bookingMode, amenities: home.amenities });
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One monthly listing, shown by living in it: the move-in, the bedrooms from above, and what is there. */
export default function LongStayHomeLayout({ homes, totalBedrooms, totalBathrooms, maxOccupants, furnishing }: {
  homes: Home[];
  totalBedrooms: number | null;
  totalBathrooms: number | null;
  maxOccupants?: number;
  furnishing?: string | null;
}) {
  if (!homes.length) return null;
  const kind = furnishingKind(furnishing), alone = homes.length === 1, own = kind?.key === "SEMI" || kind?.key === "UNFURNISHED";
  const items = kind ? mainItems(homes.map(layoutOf), kind.key) : [];
  const lists = kind && alone ? homeLists(layoutOf(homes[0]), kind.key) : null;
  const listed = lists?.brings ? { stays: lists.stays.length, brings: lists.brings.length } : null;

  return (
    <section id="roomsSection" aria-labelledby="home-layout-title" className={`stay-edge ${css.home}`}>
      <FurnishingLead id="home-layout-title" kind={kind} items={items} count={listed} />
      {kind && items.length ? <HomeScene key={homes.map((home) => home.roomCode ?? home.roomType).join()} kind={kind.key} items={items} fittings={homes.flatMap((home) => home.amenities)} /> : null}
      {homes.map((home, index) => {
        const whole = home.bookingMode === "ENTIRE_UNIT" && home.unitStyle !== "UNIT";
        const title = whole && !/^entire\b/i.test(home.roomType) ? `Entire ${home.roomType}` : home.roomType;
        const bedrooms = home.bedrooms.length || (alone ? totalBedrooms : null), bathrooms = alone ? totalBathrooms : null;
        const bath = home.bathPrivate === "yes" ? "private" : home.bathPrivate === "no" ? "shared" : "";
        const unit = home.unitStyle === "UNIT" || home.bookingMode !== "ROOM" ? "units" : "rooms";
        const facts = [
          home.floors?.floors.length && !home.floors.whole ? { Icon: Layers, text: floorWords(home.floors.floors) } : null,
          bedrooms && bedrooms > 0 ? { Icon: BedDouble, text: many(bedrooms, "bedroom") } : null,
          bathrooms && bathrooms > 0 ? { Icon: Bath, text: `${many(bathrooms, "bathroom")}${bath ? `, ${bath}` : ""}` } : bath ? { Icon: Bath, text: `${bath === "private" ? "Private" : "Shared"} bathroom` } : null,
          alone && maxOccupants && maxOccupants > 0 ? { Icon: Users, text: maxOccupants === 1 ? "1 person" : `Up to ${maxOccupants} people` } : null,
          home.roomsCount && home.roomsCount > 1
            ? { Icon: Building2, text: home.monthlyCount ? `${home.monthlyCount} of ${home.roomsCount} ${unit} by the month` : `${home.roomsCount} ${unit} like this` } : null,
        ];
        const { stays, brings } = kind ? homeLists(layoutOf(home), kind.key) : { stays: [], brings: [] as string[] };
        const hasBeds = Boolean(home.bedsSummary && home.bedsSummary !== "-");
        const listed = home.bedrooms.length ? home.bedrooms : hasBeds || own ? [{ name: "Bedroom", bedsSummary: home.bedsSummary }] : [];
        const rooms = listed.map((room, i): PlanRoom => {
          const saved = kind?.key === "SEMI" ? home.supply?.bedrooms?.[i] : undefined;
          return { ...room, ownBed: own, wardrobe: saved?.wardrobe ? "STAYS" : saved?.tenantBrings?.includes("WARDROBE") ? "BRING" : null };
        });

        return (
          <article key={`${home.roomCode ?? home.roomType}-${index}`} className={css.one}>
            <div className={css.name}>
              <h3>{title}</h3>
              {facts.some(Boolean) ? <ul className={css.facts}>{facts.map((fact) => fact && <li key={fact.text}><fact.Icon aria-hidden />{fact.text}</li>)}</ul> : null}
            </div>
            <div className={css.inside} data-plan={rooms.length > 0 || undefined}>
              {rooms.length ? <RoomPlan rooms={rooms} /> : null}
              {kind ? (
                <div className={css.sides}>
                  {stays.length ? <section className={css.side}><h4>{kind.key === "UNFURNISHED" ? "Fixed in the home" : "Already in the home"}</h4><ItemIcons items={stays} /></section> : null}
                  {brings === null ? <section className={css.side} data-at="BRING"><h4>You bring</h4><p>Anything not shown as already there.</p></section>
                    : brings.length ? <section className={css.side} data-at="BRING"><h4>You bring</h4><ItemIcons items={brings} own /></section> : null}
                </div>
              ) : null}
            </div>
          </article>
        );
      })}
    </section>
  );
}
