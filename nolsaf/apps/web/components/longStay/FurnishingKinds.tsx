"use client";

/* The three ways a monthly home can come, side by side: a filter in the search, links anywhere else. */
import Link from "next/link";
import { FURNISHING_KINDS } from "@/lib/furnishingView";
import type { Furnishing } from "@/lib/listingInventory";
import FurnitureLine, { FurnitureKey } from "./FurnitureLine";
import css from "./furnishing.module.css";

type Props =
  | { value: string; counts: Partial<Record<Furnishing, number>>; onPick: (kind: Furnishing | "") => void; href?: undefined }
  /** Null shows the kinds without a link, while long stays are closed. */
  | { href: ((kind: Furnishing) => string) | null };

export default function FurnishingKinds(props: Props) {
  return (
    <div className={css.kinds}>
      <div role="group" aria-label="Furnishing" className={css.three}>
        {FURNISHING_KINDS.map(({ key, name, promise, items }) => {
          const picking = props.href === undefined, count = picking ? props.counts[key] : undefined, on = picking && props.value === key;
          const inside = (
            <>
              <FurnitureLine items={items} quiet />
              <span className={css.words}><b>{name}{count === undefined ? null : <em>{count.toLocaleString("en-US")}</em>}</b><small>{promise}</small></span>
            </>
          );
          if (picking) return (
            <button key={key} type="button" className={css.kind} aria-pressed={on} disabled={count === 0 && !on} onClick={() => props.onPick(on ? "" : key)}
              aria-label={`${name}. ${promise}.${count === undefined ? "" : ` ${count} ${count === 1 ? "home" : "homes"}`}`}>{inside}</button>
          );
          return props.href ? <Link key={key} href={props.href(key)} className={css.kind}>{inside}</Link> : <div key={key} className={css.kind}>{inside}</div>;
        })}
      </div>
      <FurnitureKey items={FURNISHING_KINDS.flatMap(({ items }) => items)} />
    </div>
  );
}
