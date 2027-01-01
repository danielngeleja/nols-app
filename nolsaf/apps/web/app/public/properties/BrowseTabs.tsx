"use client";

/**
 * What to browse, joined to the top of the search card: the chosen tab carries
 * how many stays it holds, and the line under it slides across. The other tabs show what is waiting there for the same search, so
 * nobody opens an empty list to find out.
 */
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { BedDouble, CalendarRange, LayoutGrid, PartyPopper } from "lucide-react";
import css from "./stay-finder.module.css";

export const TABS = [
  { key: "all", label: "All stays", short: "All", Icon: LayoutGrid },
  { key: "nightly", label: "Nightly", short: "Nightly", Icon: BedDouble },
  { key: "long-stay", label: "Long stays", short: "Long stays", Icon: CalendarRange },
  { key: "events", label: "Event venues", short: "Events", Icon: PartyPopper },
] as const;
export type BrowseKey = (typeof TABS)[number]["key"];

/** The search a tab opens: prices do not carry over, since a night and a month cost differently. */
export function browseParams(current: URLSearchParams, key: BrowseKey): URLSearchParams {
  const next = new URLSearchParams(current.toString());
  next.set("rental", key);
  next.set("page", "1");
  next.delete("minPrice");
  next.delete("maxPrice");
  // Only a home by the month is furnished or not.
  if (key !== "long-stay") next.delete("furnishing");
  if (["price_asc", "price_desc"].includes(next.get("sort") ?? "")) next.delete("sort");
  return next;
}

/** How many stays the other tabs hold for this search. A count that cannot be read is left out. */
function useOtherCounts(search: string, active: string) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    const controller = new AbortController();
    TABS.filter((tab) => tab.key !== "events" && tab.key !== active).forEach(async ({ key }) => {
      const params = browseParams(new URLSearchParams(search), key);
      params.set("pageSize", "1");
      params.delete("sort");
      let total: unknown;
      try {
        const res = await fetch(`/api/public/properties?${params}`, { signal: controller.signal });
        if (res.ok) total = (await res.json())?.total;
      } catch { /* the tab still works without its count */ }
      if (controller.signal.aborted) return;
      setCounts(({ [key]: _old, ...rest }) => (typeof total === "number" ? { ...rest, [key]: total } : rest));
    });
    return () => controller.abort();
  }, [search, active]);
  return counts;
}

export default function BrowseTabs({ search, active, total, venues, onChoose }: {
  /** The search now, as a query string. */
  search: string;
  active: string;
  /** Stays in the open list; null while it loads. */
  total: number | null;
  venues: number | null;
  onChoose: (params: URLSearchParams) => void;
}) {
  const still = useReducedMotion();
  const others = useOtherCounts(search, active);
  const count = (key: BrowseKey) => (key === "events" ? venues : key === active ? total : others[key] ?? null);

  return (
    <div role="group" aria-label="What to browse" className={css.tabs}>
      {TABS.map(({ key, label, short, Icon }) => {
        const on = active === key, n = count(key);
        return (
          <button key={key} type="button" className={css.tab} aria-pressed={on} aria-label={n == null ? label : `${label}, ${n.toLocaleString("en-US")}`}
            onClick={() => { if (!on) onChoose(browseParams(new URLSearchParams(search), key)); }}>
            <Icon aria-hidden />
            <span><span className="hidden sm:inline">{label}</span><span className="sm:hidden">{short}</span></span>
            {/* The room for the number is kept, so nothing moves when it arrives. */}
            <b aria-hidden style={n == null ? { visibility: "hidden" } : undefined}>{(n ?? 0).toLocaleString("en-US")}</b>
            {on ? <motion.i layoutId="browse-tab-line" aria-hidden transition={still ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }} className={css.under} /> : null}
          </button>
        );
      })}
    </div>
  );
}
