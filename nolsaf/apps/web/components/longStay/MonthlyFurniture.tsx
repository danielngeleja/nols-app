"use client";

/** What stays in the home a tenant rents. The listing's own furniture counts; the rest is added here for monthly tenants. */
import { Armchair, BedDouble, Check, CookingPot, Plus, Refrigerator, Shirt, Utensils, type LucideIcon } from "lucide-react";
import { FURNITURE, furnitureNeeds, staysIn, type FurnitureFacts, type FurnitureKey } from "@/lib/monthlyFurniture";
import css from "./monthly-photos.module.css";

const LOOK: Record<FurnitureKey, { name: string; Icon: LucideIcon }> = { BED: { name: "Beds", Icon: BedDouble }, SEATING: { name: "Seating", Icon: Armchair }, COOKING: { name: "Cooking", Icon: CookingPot }, TABLE: { name: "Table", Icon: Utensils }, FRIDGE: { name: "Fridge", Icon: Refrigerator }, WARDROBE: { name: "Wardrobe", Icon: Shirt } };

export default function MonthlyFurniture({ furnishing, facts, beds, added, onToggle }: { furnishing: string | null | undefined; facts: FurnitureFacts; beds: string[]; added: string[]; onToggle: (item: string) => void }) {
  const needs = furnitureNeeds(furnishing, facts, added);
  const stop = (key: FurnitureKey, done: boolean, body: React.ReactNode, listed: boolean) => {
    const { name, Icon } = LOOK[key], must = needs.includes(key);
    return <li key={key} data-done={done ? "" : undefined} data-must={must ? "" : undefined}><i aria-hidden>{done ? <Check /> : <Icon />}</i><p><b>{name}</b><small>{must ? "Needed" : listed ? "In your listing" : done ? "Added" : "Optional"}</small></p><div>{body}</div></li>;
  };
  return (
    <ol className={css.parts}>
      {stop("BED", facts.beds === "ALL", facts.beds === "ALL" ? <span className={css.says}>{beds.join(", ")}</span> : <span className={css.says}>{furnishing === "FURNISHED" ? "Not every bedroom has a bed. Edit the property to add it, or choose Semi." : beds.join(", ") || "None"}</span>, facts.beds === "ALL")}
      {FURNITURE.map(({ key, items }) => {
        const listed = facts.has.includes(key), done = staysIn(key, facts, added);
        const offered = listed ? items.filter((item) => added.includes(item)) : items;
        return stop(key, done, offered.map((item) => { const on = added.includes(item), Icon = on ? Check : Plus; return <button key={item} type="button" className={css.pick} aria-pressed={on} onClick={() => onToggle(item)}><Icon aria-hidden />{item}</button>; }), listed);
      })}
    </ol>
  );
}
