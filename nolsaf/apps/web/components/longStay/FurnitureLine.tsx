/*
 * A home's furniture standing on its floor. Solid green is in the home, dashed
 * blue is what the tenant brings, green without a fill is only partly there.
 * One drawing for the search filter, the cards and the home's own page.
 */
import type { ReactNode } from "react";
import { furnitureInWords, type MainItems } from "@/lib/furnishingView";
import type { SupplyKey } from "@/lib/listingInventory";
import css from "./furnishing.module.css";

const SHAPES: Record<SupplyKey, { width: number; shape: ReactNode }> = {
  BED: { width: 38, shape: <><path d="M2 3v22M36 16v9" /><rect x="2" y="13" width="34" height="8" rx="2" /><rect x="5" y="8.5" width="10" height="4.5" rx="1.5" /></> },
  WARDROBE: { width: 19, shape: <><rect x="2" y="1.5" width="15" height="23" rx="1" /><path d="M9.5 1.5v23M7 12v3M12 12v3" /></> },
  SEATING: { width: 34, shape: <><rect x="6" y="6" width="22" height="10" rx="2.5" /><rect x="6" y="15" width="22" height="6.5" /><rect x="2" y="11" width="5" height="11" rx="2.2" /><rect x="27" y="11" width="5" height="11" rx="2.2" /><path d="M5 22v3M29 22v3" /></> },
  TABLE: { width: 28, shape: <><rect x="2" y="11" width="24" height="3" rx="1" /><path d="M5 14v11M23 14v11M14 11V7" /><circle cx="14" cy="4.8" r="2.3" /></> },
  COOKING: { width: 19, shape: <><rect x="2" y="7" width="15" height="17.5" rx="1" /><path d="M2 12h15M5.5 9.5h.5M9.3 9.5h.5M13 9.5h.5" /><rect x="5" y="15" width="9" height="6" rx="1" /><path d="M5 7V4h7v3" /></> },
  FRIDGE: { width: 17, shape: <><rect x="2" y="1.5" width="13" height="23" rx="2" /><path d="M2 10h13M5 5v2M5 13v4" /></> },
};

/** `quiet` when the words beside it already say the same. */
export default function FurnitureLine({ items, quiet, className = "" }: { items: MainItems; quiet?: boolean; className?: string }) {
  if (!items.length) return null;
  const words = furnitureInWords(items);
  return (
    <span className={`${css.line} ${className}`} {...(quiet ? { "aria-hidden": true } : { role: "img", "aria-label": words, title: words })}>
      {items.map(({ key, at }) => <svg key={key} data-at={at} data-item={key} viewBox={`0 0 ${SHAPES[key].width} 26`} style={{ width: `calc(var(--tall, 26px) * ${(SHAPES[key].width / 26).toFixed(3)})` }} aria-hidden>{SHAPES[key].shape}</svg>)}
    </span>
  );
}

const MEANS = [["STAYS", "In the home"], ["PART", "Partly in the home"], ["BRING", "You bring"]] as const;
/** What the colours mean, naming only the ones drawn. */
export const FurnitureKey = ({ items }: { items: MainItems }) => (
  <p className={css.key}>{MEANS.filter(([at]) => items.some((item) => item.at === at)).map(([at, text]) => <span key={at} data-at={at}>{text}</span>)}</p>
);
