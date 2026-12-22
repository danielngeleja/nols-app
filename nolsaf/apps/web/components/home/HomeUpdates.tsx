"use client";

/**
 * What is new at NoLSAF, drawn as a short route. Each update is a stop marked with its day; the
 * line travels to the next stop while an update has its turn, and that update tells its story.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";
import { ChevronRight } from "lucide-react";
import { updateAnchor } from "@/lib/updateLink";

type Update = { id: string; title: string; content?: string | null; createdAt: string };

const TURN_SECONDS = 7;
const part = (value: string, options: Intl.DateTimeFormatOptions) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { ...options, timeZone: "Africa/Dar_es_Salaam" });
};
const isNew = (value: string) => Date.now() - new Date(value).getTime() < 30 * 86_400_000;
const story = (value: string | null | undefined) => {
  const words = String(value ?? "").replace(/\s+/g, " ").trim().split(" ");
  return words.length > 26 ? [...words.slice(0, 25), `${words[25].replace(/[.,;:]$/, "")}...`] : words;
};

export default function HomeUpdates() {
  const still = useReducedMotion();
  const block = useRef<HTMLElement>(null);
  const seen = useInView(block, { amount: 0.4 });
  const [updates, setUpdates] = useState<Update[]>([]);
  const [active, setActive] = useState(0);
  const [held, setHeld] = useState(false);
  const turning = !still && !held && seen && updates.length > 1;

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/public/updates", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => setUpdates((Array.isArray(data?.items) ? data.items : []).filter((update: Update) => update?.title).sort((a: Update, b: Update) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 3)))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!turning) return;
    const timer = window.setTimeout(() => setActive((now) => (now + 1) % updates.length), TURN_SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [turning, active, updates.length]);

  const travel = { duration: turning ? TURN_SECONDS : 0, ease: "linear" } as const;

  return (
    <section ref={block} aria-labelledby="latest-updates-heading" className={updates.length ? "mt-10 sm:mt-12" : ""}>
      {updates.length ? (
        <>
          <div className="flex items-center justify-between gap-4">
            <h2 id="latest-updates-heading" className="m-0 text-[20px] font-bold leading-tight tracking-tight text-slate-900 sm:text-[24px]">News from NoLSAF</h2>
            <Link href="/updates" className="group/all inline-flex flex-none items-center gap-0.5 text-[13.5px] font-semibold text-[#02665e] no-underline hover:no-underline">
              See all
              <ChevronRight className="h-4 w-4 transition-transform group-hover/all:translate-x-0.5" aria-hidden />
            </Link>
          </div>

          <ol className="m-0 mt-4 list-none p-0 md:flex" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
            {updates.map((update, index) => {
              const open = index === active;
              const last = index === updates.length - 1;
              return (
                <li key={update.id} onMouseEnter={() => setActive(index)} className="min-w-0 md:basis-0 md:transition-[flex-grow] md:duration-700 md:ease-[cubic-bezier(0.22,1,0.36,1)]" style={{ flexGrow: open ? 1.9 : 1 }}>
                  <Link href={`/updates#${updateAnchor(update.title)}`} onFocus={() => setActive(index)} className="group/update relative flex gap-3.5 text-slate-900 no-underline outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-[#02665e]/40 md:block">
                    {/* The stop, and the road from it: across on wide screens, down on phones. */}
                    <span className="flex flex-none flex-col items-center md:flex-row">
                      <span className="relative flex h-9 w-9 flex-none items-center justify-center">
                        {open && !still ? <motion.span aria-hidden className="absolute inset-0 rounded-full bg-[#02665e]" initial={{ scale: 1, opacity: 0.35 }} animate={{ scale: 1.55, opacity: 0 }} transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }} /> : null}
                        <span className={`relative box-border flex h-9 w-9 items-center justify-center rounded-full border-2 border-solid text-[13px] font-bold tabular-nums transition-colors duration-500 ${open ? "border-[#02665e] bg-[#02665e] text-white" : "border-slate-300 bg-white text-slate-600"}`}>{part(update.createdAt, { day: "numeric" })}</span>
                      </span>
                      <span className="hidden flex-none pl-2.5 pr-3 text-xs font-medium text-slate-500 md:block">
                        {part(update.createdAt, { month: "short", year: "numeric" })}
                        {isNew(update.createdAt) ? <span className="ml-1.5 font-semibold text-[#02665e]">New</span> : null}
                      </span>
                      <span aria-hidden className={`relative block w-0.5 flex-1 md:mr-2.5 md:h-0.5 md:w-auto ${last ? "md:bg-gradient-to-r md:from-slate-200 md:to-transparent" : "bg-slate-200"}`}>
                        {open && updates.length > 1 ? (
                          <>
                            <motion.span key={`across-${turning}`} className={`absolute inset-y-0 left-0 hidden rounded-full md:block ${last ? "bg-gradient-to-r from-[#02665e] to-transparent" : "bg-[#02665e]"}`} initial={{ width: turning ? "0%" : "100%" }} animate={{ width: "100%" }} transition={travel} />
                            {last ? null : <motion.span key={`down-${turning}`} className="absolute inset-x-0 top-0 rounded-full bg-[#02665e] md:hidden" initial={{ height: turning ? "0%" : "100%" }} animate={{ height: "100%" }} transition={travel} />}
                          </>
                        ) : null}
                      </span>
                    </span>

                    <span className={`block min-w-0 flex-1 md:h-[64px] md:pb-0 md:pr-6 md:pt-2.5 ${last ? "" : "pb-5"}`}>
                      <span className="block text-xs font-medium text-slate-500 md:hidden">
                        {part(update.createdAt, { month: "short", year: "numeric" })}
                        {isNew(update.createdAt) ? <span className="ml-1.5 font-semibold text-[#02665e]">New</span> : null}
                      </span>
                      <span className={`text-[15px] font-semibold leading-snug transition-colors duration-500 group-hover/update:text-[#02665e] ${open ? "line-clamp-2 text-slate-900 md:line-clamp-1" : "line-clamp-2 text-slate-600"}`}>{update.title}</span>
                      {open ? (
                        <span className="mt-0.5 hidden text-[13px] leading-[19px] text-slate-600 md:line-clamp-2">
                          {story(update.content).map((word, at) => (
                            <motion.span key={`${word}-${at}`} initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: still ? 0 : 0.45 + at * 0.045, duration: 0.3 }}>{word} </motion.span>
                          ))}
                        </span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </>
      ) : null}
    </section>
  );
}
