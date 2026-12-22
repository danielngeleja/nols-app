"use client";

/**
 * What the home search bar knows about real stays: the places that open under "Where",
 * the count on the Search button, and one quiet link below. Every number is counted
 * from the live listing.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Search } from "lucide-react";

export type SearchPlace = { name: string; stays: number };

export const placeRegion = (name: string) => name.toLowerCase().replace(/\s+/g, "-");

const stays = (count: number) => `${count.toLocaleString("en-US")} ${count === 1 ? "stay" : "stays"}`;

/** How many stays this search holds; null while unknown, so nothing wrong is ever shown. */
export function useSearchTotal(search: string): number | null {
  const [found, setFound] = useState<{ search: string; total: number } | null>(null);
  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/public/properties?${search}&page=1&pageSize=1`, { signal: controller.signal });
        const total = response.ok ? (await response.json())?.total : null;
        if (typeof total === "number") setFound({ search, total });
      } catch { /* the search still works without its number */ }
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [search]);
  return search && found?.search === search ? found.total : null;
}

/** A small search button that opens up to say what the visitor is about to see. */
export function SearchButton({ total }: { total: number | null }) {
  const still = useReducedMotion();
  return (
    <button
      type="submit"
      aria-label={total ? `Show ${stays(total)}` : "Search stays"}
      className="order-7 box-border hidden h-9 min-w-9 flex-none cursor-pointer items-center justify-center self-center rounded-md border-0 bg-[#02665e] px-2.5 text-[13px] font-semibold text-white outline-none [font-family:inherit] transition-colors hover:bg-[#014e47] focus-visible:ring-2 focus-visible:ring-[#02665e]/30 md:flex"
    >
      <Search className="h-4 w-4 flex-none" aria-hidden />
      <AnimatePresence initial={false}>
        {total ? (
          <motion.span className="overflow-hidden whitespace-nowrap tabular-nums" initial={still ? false : { width: 0, opacity: 0 }} animate={{ width: "auto", opacity: 1 }} exit={still ? undefined : { width: 0, opacity: 0 }} transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}>
            <span className="pl-1.5">{stays(total)}</span>
          </motion.span>
        ) : null}
      </AnimatePresence>
    </button>
  );
}

/** The "Where" part of the bar. The places open under it while it is in use, and narrow down as the visitor types. */
export function WhereField({ value, places, onType, onPick }: {
  value: string;
  places: SearchPlace[];
  onType: (text: string) => void;
  onPick: (name: string) => void;
}) {
  const still = useReducedMotion();
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const [active, setActive] = useState(-1);
  const typed = value.trim().toLowerCase();
  const exact = places.some((place) => place.name.toLowerCase() === typed);
  const shown = exact ? places : places.filter((place) => place.name.toLowerCase().includes(typed));

  // The hero hides what runs past it, so the list is placed on the page itself, right under the bar.
  const open = () => {
    const box = field.current?.getBoundingClientRect();
    if (box) setAt({ left: box.left + window.scrollX - 4, top: box.bottom + window.scrollY + 10 });
    setActive(-1);
  };
  const close = () => setAt(null);
  const pick = (name: string) => { onPick(name); close(); input.current?.blur(); };

  return (
    <div ref={field} onClick={() => input.current?.focus()} className="order-1 flex min-w-0 flex-[1.5] cursor-text items-center rounded-md px-3 text-left transition-colors hover:bg-slate-50 focus-within:bg-slate-100">
        <input
          ref={input}
          role="combobox"
          data-field-focus
          aria-label="Where"
          aria-expanded={Boolean(at && shown.length)}
          aria-controls="search-places"
          aria-activedescendant={active >= 0 ? `search-place-${active}` : undefined}
          autoComplete="off"
          value={value}
          onFocus={open}
          onBlur={close}
          onChange={(event) => { onType(event.target.value); if (!at) open(); setActive(-1); }}
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
            if (!at || !shown.length) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setActive((now) => (now + (event.key === "ArrowDown" ? 1 : now < 0 ? 0 : -1) + shown.length) % shown.length);
            }
            if (event.key === "Enter" && active >= 0) { event.preventDefault(); pick(shown[active].name); }
          }}
          placeholder="Where to?"
          className="block w-full min-w-0 !border-0 bg-transparent !p-0 text-[13.5px] font-medium text-slate-900 outline-none [font-family:inherit] placeholder:font-medium placeholder:text-slate-500"
        />
      {at && shown.length > 0 && createPortal(
        <motion.div id="search-places" role="listbox" onClick={(event) => event.stopPropagation()} aria-label="Places with stays" initial={still ? false : { opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}
          className="absolute z-40 box-border max-h-[300px] w-[250px] overflow-y-auto rounded-lg border border-solid border-slate-200 bg-white p-1 shadow-[0_18px_40px_-16px_rgba(15,23,42,0.35)]" style={at}>
          {shown.map((place, index) => (
            <button key={place.name} id={`search-place-${index}`} type="button" role="option" tabIndex={-1} aria-selected={place.name.toLowerCase() === typed}
              onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => pick(place.name)}
              className={`flex h-9 w-full cursor-pointer items-center rounded-md border-0 px-3 text-left text-[13px] outline-none [font-family:inherit] ${index === active ? "bg-slate-100" : "bg-transparent"} ${place.name.toLowerCase() === typed ? "font-semibold text-[#02665e]" : "font-medium text-slate-800"}`}>
              <span className="min-w-0 flex-1 truncate">{place.name}</span>
              <span className="flex-none text-xs font-normal tabular-nums text-slate-500">{stays(place.stays)}</span>
            </button>
          ))}
        </motion.div>,
        document.body,
      )}
    </div>
  );
}

/** One quiet link under the bar. */
export function SearchFootnote({ total }: { total: number | null }) {
  return (
    <div className="mt-3.5 flex min-h-5 items-center justify-center text-[13px]">
      <Link href="/public/properties" className="group inline-flex items-center gap-1.5 font-semibold text-white no-underline hover:underline">
        {total ? `See all ${stays(total)}` : "See all stays"}
        <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Link>
    </div>
  );
}
