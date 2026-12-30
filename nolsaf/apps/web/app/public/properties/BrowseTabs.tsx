"use client";

/**
 * What to browse, and the heading of the list below it, in one line: the chosen
 * tab names the list and carries how many it holds, and the line under it slides
 * across. The other tabs show what is waiting there for the same search, so
 * nobody opens an empty list to find out.
 */
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { BedDouble, CalendarRange, LayoutGrid, PartyPopper } from "lucide-react";

const TABS = [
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

export default function BrowseTabs({ search, active, total, venues, note, onChoose }: {
  /** The search now, as a query string. */
  search: string;
  active: string;
  /** Stays in the open list; null while it loads. */
  total: number | null;
  venues: number | null;
  /** What order the list is in, and which part of it is showing. */
  note?: string;
  onChoose: (params: URLSearchParams) => void;
}) {
  const still = useReducedMotion();
  const others = useOtherCounts(search, active);
  const count = (key: BrowseKey) => (key === "events" ? venues : key === active ? total : others[key] ?? null);

  return (
    <div className="[&_*]:box-border">
      <div className="flex items-stretch justify-between gap-4 border-0 border-b border-solid border-slate-200">
        <div role="group" aria-label="What to browse" className="grid flex-1 grid-cols-4 sm:flex sm:flex-none sm:gap-7">
          {TABS.map(({ key, label, short, Icon }) => {
            const on = active === key, n = count(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                aria-label={n == null ? label : `${label}, ${n.toLocaleString("en-US")}`}
                onClick={() => { if (!on) onChoose(browseParams(new URLSearchParams(search), key)); }}
                className={`group relative flex min-w-0 cursor-pointer flex-col items-center gap-1 border-0 bg-transparent px-0.5 pb-2.5 pt-1.5 [font-family:inherit] transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#02665e] sm:flex-row sm:gap-2 sm:px-0 sm:pb-3.5 sm:pt-2 ${on ? "text-slate-950" : "text-slate-600 hover:text-[#02665e]"}`}
              >
                <span className="relative flex-none">
                  <Icon strokeWidth={on ? 2.2 : 1.8} className={`block h-[22px] w-[22px] transition-[color,transform] duration-300 motion-safe:group-hover:-translate-y-0.5 sm:h-5 sm:w-5 ${on ? "text-[#02665e]" : ""}`} aria-hidden />
                  {/* Phones: the number sits beside the icon, so the names never run into each other. */}
                  <span aria-hidden className={`absolute left-full top-0 pl-1 text-[12px] font-bold leading-none tabular-nums transition-opacity duration-300 sm:hidden ${n == null ? "opacity-0" : "opacity-100"} ${on ? "text-[#02665e]" : "text-slate-500"}`}>{(n ?? 0).toLocaleString("en-US")}</span>
                </span>
                <span className="flex max-w-full items-baseline gap-1.5 whitespace-nowrap text-[12.5px] font-bold leading-tight sm:text-[16px]">
                  <span className="hidden sm:inline">{label}</span><span className="sm:hidden">{short}</span>
                  <span aria-hidden className={`hidden min-w-[1ch] text-[14px] font-semibold tabular-nums transition-opacity duration-300 sm:inline ${n == null ? "opacity-0" : "opacity-100"} ${on ? "text-[#02665e]" : "text-slate-500"}`}>{(n ?? 0).toLocaleString("en-US")}</span>
                </span>
                {on ? <motion.span layoutId="browse-tab-line" aria-hidden transition={still ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }} className="absolute inset-x-0 -bottom-px h-[3px] rounded-t-full bg-[#02665e]" /> : null}
              </button>
            );
          })}
        </div>
        {note ? <p className="m-0 hidden self-center pb-1 text-right text-[13px] tabular-nums text-slate-600 lg:block">{note}</p> : null}
      </div>
      {active === "events" ? null : <h2 className="sr-only">{TABS.find((tab) => tab.key === active)?.label ?? "Stays"}</h2>}
      {note ? <p className="m-0 mt-2.5 text-[13px] tabular-nums text-slate-600 lg:hidden">{note}</p> : null}
    </div>
  );
}
