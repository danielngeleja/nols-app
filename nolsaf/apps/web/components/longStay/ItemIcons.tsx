/* Things in a home as pictures with their names. */
import { BedDouble, Blinds, CookingPot, Droplets, Fan, Heater, House, Refrigerator, Shirt, ShieldCheck, Sofa, Sparkles, Table2, Zap, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { BATHROOM_ICONS, HOME_AMENITIES_ICONS, OTHER_AMENITIES_ICONS } from "@/lib/amenityIcons";
import css from "./item-icons.module.css";

type Icon = ComponentType<{ className?: string }>;
const NAMED = new Map<string, Icon>(Object.entries({ ...OTHER_AMENITIES_ICONS, ...HOME_AMENITIES_ICONS, ...BATHROOM_ICONS }).map(([name, Picture]) => [name.toLowerCase(), Picture]));
const BY_WORD: Array<[RegExp, LucideIcon]> = [
  [/\bbeds?\b|mattress/i, BedDouble], [/wardrobe|clothes/i, Shirt], [/sofa|couch|chair|seat/i, Sofa], [/table|desk/i, Table2], [/stove|cook|oven|kitchen|hob/i, CookingPot], [/fridge|freezer|refrigerator/i, Refrigerator],
  [/heater/i, Heater], [/\bfans?\b/i, Fan], [/curtain|blind/i, Blinds], [/water|sink|shower|bath/i, Droplets], [/power|electric|solar|internet|wi-?fi/i, Zap], [/guard|security|alarm|safe|fire|aid/i, ShieldCheck], [/clean|laundry/i, Sparkles],
];
export const iconOf = (item: string, fallback: Icon = House): Icon => NAMED.get(item.trim().toLowerCase()) ?? BY_WORD.find(([match]) => match.test(item))?.[1] ?? fallback;

/** `own` is what the tenant brings. `wide` puts the name beside the picture, for longer names. */
export default function ItemIcons({ items, own, wide, fallback, pictures }: { items: string[]; own?: boolean; wide?: boolean; fallback?: Icon; pictures?: Record<string, Icon> }) {
  return (
    <ul className={css.items} data-own={own || undefined} data-wide={wide || undefined}>
      {items.map((item) => { const Picture = pictures?.[item] ?? iconOf(item, fallback); return <li key={item}><i aria-hidden><Picture /></i><span>{item}</span></li>; })}
    </ul>
  );
}
