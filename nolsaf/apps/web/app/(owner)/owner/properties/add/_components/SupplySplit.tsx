"use client";

import { Armchair, BedDouble, Check, CookingPot, DoorClosed, HandHelping, House, Refrigerator, Table2, type LucideIcon } from "lucide-react";
import { SUPPLY_ITEMS, supplyName, type SupplyKey } from "@/lib/listingInventory";
import css from "./supply-split.module.css";

const ICONS: Record<SupplyKey, LucideIcon> = { BED: BedDouble, WARDROBE: DoorClosed, SEATING: Armchair, TABLE: Table2, COOKING: CookingPot, FRIDGE: Refrigerator };
type SharedKey = Exclude<SupplyKey, "BED">;
/** The item listed when the owner says it stays, before anything more exact is picked. */
const ITEM: Record<"home" | "room", Record<SharedKey, string>> = {
  home: { WARDROBE: "Freestanding wardrobe", SEATING: "Sofa set", TABLE: "Dining table", COOKING: "Stove", FRIDGE: "Refrigerator" },
  room: { WARDROBE: "Wardrobe", SEATING: "Chair", TABLE: "Table", COOKING: "Stove", FRIDGE: "Mini Fridge" },
};
export type SupplyChoice = "STAYS" | "BRINGS" | null;

/** One main item of a semi-furnished home: it stays, or the tenant brings it. */
export function SupplyRow({ item, whole, name, value, note, onChange }: {
  item: SupplyKey;
  whole: boolean;
  /** Tells screen readers which room this is about. */
  name: string;
  value: SupplyChoice;
  note?: string;
  onChange: (value: "STAYS" | "BRINGS") => void;
}) {
  const Icon = ICONS[item], label = supplyName(item, whole);
  return (
    <div className={css.row} data-value={value ?? undefined}>
      <i aria-hidden><Icon /></i>
      <b>{label}{note && <small>{note}</small>}</b>
      <span role="radiogroup" aria-label={`${label}, ${name}`}>
        <button type="button" role="radio" aria-checked={value === "STAYS"} onClick={() => onChange("STAYS")}>{value === "STAYS" ? <Check aria-hidden /> : <House aria-hidden />}Stays</button>
        <button type="button" role="radio" aria-checked={value === "BRINGS"} onClick={() => onChange("BRINGS")}>{value === "BRINGS" ? <Check aria-hidden /> : <HandHelping aria-hidden />}Tenant brings</button>
      </span>
    </div>
  );
}

/** The main items a whole home or one room shares. "Stays" lists the item; "Tenant brings" takes it off the list. */
export function SupplySplit({ keys, whole, name, items, setItems, text, setText, brings, setBrings }: {
  keys: SharedKey[];
  whole: boolean;
  name: string;
  items: string[]; setItems: (value: string[]) => void;
  /** Items typed by hand, separated with commas. */
  text: string; setText: (value: string) => void;
  brings: SupplyKey[]; setBrings: (value: SupplyKey[]) => void;
}) {
  const typed = text.split(",").map(item => item.trim()).filter(Boolean);
  return (
    <div className={css.rows}>
      {keys.map(key => {
        const match = SUPPLY_ITEMS[key];
        const listed = [...items, ...typed].filter(item => match.test(item.trim()));
        const usual = ITEM[whole ? "home" : "room"][key];
        return <SupplyRow key={key} item={key} whole={whole} name={name}
          value={listed.length ? "STAYS" : brings.includes(key) ? "BRINGS" : null}
          note={listed.filter(item => item !== supplyName(key, whole)).join(", ")}
          onChange={value => {
            const others = brings.filter(other => other !== key);
            if (value === "STAYS") {
              setBrings(others);
              if (!listed.length) setItems([...items, usual]);
              return;
            }
            setBrings([...others, key]);
            setItems(items.filter(item => !match.test(item.trim())));
            if (typed.some(item => match.test(item))) setText(typed.filter(item => !match.test(item)).join(", "));
          }} />;
      })}
    </div>
  );
}
