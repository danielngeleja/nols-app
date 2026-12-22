"use client";

/**
 * A slim bar that takes over once the stay's name has scrolled away: the parts of the
 * page on one line, with a marker that slides to the part in view. On a wide screen it
 * also carries the name and the next step; phones keep those in the bar at the bottom.
 * It sits under the site header, and closes the gap when that header hides.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";

type Part = { id: string; label: string };
const BAR = 48;

/** How much of the top the site header covers right now. */
function headerCover() {
  const header = document.querySelector<HTMLElement>("header.fixed");
  if (!header || header.classList.contains("-translate-y-full")) return 0;
  const inner = header.firstElementChild?.firstElementChild as HTMLElement | null;
  return inner ? Math.round(inner.offsetHeight + (parseFloat(getComputedStyle(inner).marginTop) || 0)) + 6 : header.offsetHeight;
}

export default function StayDock({ title, parts, action }: { title: string; parts: Part[]; action?: ReactNode }) {
  const still = useReducedMotion(), line = useId();
  const [shown, setShown] = useState(false);
  const [cover, setCover] = useState(0);
  const [at, setAt] = useState("");
  const [here, setHere] = useState<string[]>([]);
  const row = useRef<HTMLDivElement>(null);

  const look = useCallback(() => {
    const top = headerCover();
    setCover(top);
    const name = document.getElementById("stay-top");
    setShown(Boolean(name && name.getBoundingClientRect().bottom < Math.max(top, 40)));
    const places = parts.flatMap(({ id }) => { const el = document.getElementById(id); return el ? [{ id, top: el.getBoundingClientRect().top }] : []; }).sort((a, b) => a.top - b.top);
    const ids = places.map(({ id }) => id);
    setHere((old) => (old.join() === ids.join() ? old : ids));
    const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    const passed = places.filter((place) => place.top <= top + BAR + 40);
    setAt((end ? places.at(-1) : passed.at(-1) ?? places[0])?.id ?? "");
  }, [parts]);

  useEffect(() => {
    let frame = 0, later = 0;
    const ask = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(look); };
    // The site header changes its class a moment after scrolling stops.
    const settle = () => { ask(); window.clearTimeout(later); later = window.setTimeout(ask, 450); };
    ask();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    const header = document.querySelector("header.fixed");
    const watch = new MutationObserver(settle);
    if (header) watch.observe(header, { attributes: true, attributeFilter: ["class"] });
    return () => { cancelAnimationFrame(frame); window.clearTimeout(later); window.removeEventListener("scroll", ask); window.removeEventListener("resize", ask); watch.disconnect(); };
  }, [look]);

  useEffect(() => {
    const list = row.current, tab = list?.querySelector<HTMLElement>("[aria-current]");
    if (list && tab && list.scrollWidth > list.clientWidth) list.scrollTo({ left: tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2, behavior: still ? "auto" : "smooth" });
  }, [at, still]);

  const go = (id: string) => {
    const el = document.getElementById(id);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 88 - BAR, behavior: still ? "auto" : "smooth" });
  };
  const tabs = here.flatMap((id) => parts.find((part) => part.id === id) ?? []);
  if (tabs.length < 2) return null;

  return (
    <div inert={!shown} style={{ paddingTop: cover }}
      className={`fixed inset-x-0 top-0 z-30 border-0 border-b border-solid border-slate-200 bg-white transition-[padding,transform,opacity] duration-[400ms] ease-[cubic-bezier(.22,.8,.24,1)] motion-reduce:transition-none ${shown ? "translate-y-0 opacity-100" : "-translate-y-full opacity-0"}`}>
      <div className="public-container flex items-center gap-8" style={{ height: BAR }}>
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" })} title="Back to the top"
          className="hidden max-w-[260px] flex-none cursor-pointer truncate border-0 bg-transparent p-0 text-[15px] font-bold text-slate-950 [font-family:inherit] hover:text-[#02665e] lg:block">{title}</button>
        <nav aria-label="Parts of this page" className="h-full min-w-0 flex-1">
          <div ref={row} className="relative flex h-full justify-between gap-x-5 overflow-x-auto px-2 [scrollbar-width:none] sm:justify-start sm:gap-x-7 sm:px-0 [&::-webkit-scrollbar]:hidden">
            {tabs.map(({ id, label }) => (
              <button key={id} type="button" onClick={() => go(id)} aria-current={id === at ? "location" : undefined}
                className={`relative flex h-full flex-none cursor-pointer items-center whitespace-nowrap border-0 bg-transparent p-0 text-[14px] transition-colors [font-family:inherit] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#02665e] ${id === at ? "font-semibold text-[#02665e]" : "font-medium text-slate-600 hover:text-slate-950"}`}>
                {label}
                {id === at ? <motion.span layoutId={`${line}-here`} aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-full bg-[#02665e]" transition={still ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 38 }} /> : null}
              </button>
            ))}
          </div>
        </nav>
        {action ? <div className="hidden flex-none items-center gap-4 lg:flex">{action}</div> : null}
      </div>
    </div>
  );
}
