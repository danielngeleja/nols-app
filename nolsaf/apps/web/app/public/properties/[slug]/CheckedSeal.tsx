"use client";

/**
 * NoLSAF's check: one smooth badge that keeps turning over. Its first side is the
 * tick and the date; each turn after that shows one thing from the recorded
 * checklist, named beside it. It rests under a pointer or focus, stays on the tick
 * when movement is turned off, and the whole of it opens the certificate.
 */
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Camera, Check, House, MapPin, ThumbsUp, type LucideIcon } from "lucide-react";

/** Ten soft petals; rounded so the server and the browser write the same path. */
const EDGE = `M${Array.from({ length: 180 }, (_, k) => {
  const a = (k / 180) * Math.PI * 2, r = 28 + 1.7 * Math.cos(10 * a);
  return `${(30 + r * Math.cos(a)).toFixed(2)} ${(30 + r * Math.sin(a)).toFixed(2)}`;
}).join("L")}Z`;

/** How the checklist words things, and the side that shows it. */
const SIDES: Array<[RegExp, LucideIcon, string]> = [
  [/photo/i, Camera, "Photos"],
  [/location/i, MapPin, "Location"],
  [/approved/i, ThumbsUp, "Listing approved"],
  [/detail|room|amenit/i, House, "Property details"],
];

export default function CheckedSeal({ date, href, checklist }: { date: string; href?: string | null; checklist: string[] }) {
  const still = useReducedMotion();
  const [turn, setTurn] = useState(0);
  const [rest, setRest] = useState(false);
  const sides: Array<{ Icon: LucideIcon; words: string }> = [{ Icon: Check, words: date }];
  for (const item of checklist) {
    const [, Icon, words] = SIDES.find(([match]) => match.test(item)) ?? [];
    if (Icon && words && !sides.some((side) => side.words === words)) sides.push({ Icon, words });
  }
  // Every side is shown twice, then the seal rests on its date.
  const moving = !still && !rest && sides.length > 1 && turn < sides.length * 2;
  useEffect(() => {
    if (!moving) return;
    const timer = window.setInterval(() => { if (!document.hidden) setTurn((n) => n + 1); }, 2600);
    return () => window.clearInterval(timer);
  }, [moving]);

  /** The side facing away takes the next icon, so it is ready before it comes round. */
  const face = (back: boolean) => {
    const n = turn % 2 === (back ? 1 : 0) ? turn : Math.max(0, turn - 1);
    const { Icon } = sides[n % sides.length]!;
    return (
      <span className={`absolute inset-0 grid place-items-center [backface-visibility:hidden] ${back ? "[transform:rotateY(180deg)]" : ""}`}>
        <svg viewBox="0 0 60 60" className="absolute inset-0 h-full w-full"><path d={EDGE} fill="#02665e" className={`origin-center [transform-box:view-box] motion-safe:animate-[spin_24s_linear_infinite] ${moving ? "" : "![animation-play-state:paused]"}`} /></svg>
        <Icon className={`relative text-white ${Icon === Check ? "h-[58%] w-[58%]" : "h-[46%] w-[46%]"}`} strokeWidth={Icon === Check ? 3.2 : 2.2} />
      </span>
    );
  };
  const body = (
    <>
      <motion.span aria-hidden className="block h-9 w-9 flex-none [perspective:260px]"
        initial={still ? false : { scale: 0.4, opacity: 0 }} whileInView={{ scale: 1, opacity: 1 }} viewport={{ once: true }} transition={still ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 16 }}>
        <motion.span className="relative block h-full w-full [transform-style:preserve-3d]" initial={false} animate={{ rotateY: turn * 180 }} transition={{ duration: still ? 0 : 0.75, ease: [0.45, 0, 0.2, 1] }}>
          {face(false)}{face(true)}
        </motion.span>
      </motion.span>
      <span className="min-w-0 leading-tight">
        <span className="flex items-center gap-1 text-[13px] font-semibold text-slate-950">Checked by NoLSAF{href ? <ArrowRight className="h-3.5 w-3.5 text-[#02665e] transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden /> : null}</span>
        {date ? <span className="sr-only">{date}</span> : null}
        {/* Every wording shares one cell, so nothing beside it moves as they change. */}
        <span aria-hidden className="mt-0.5 grid overflow-hidden text-[12.5px] text-slate-600">
          {sides.map(({ words }, k) => {
            const on = k === turn % sides.length;
            return <span key={words} className={`col-start-1 row-start-1 whitespace-nowrap transition-[opacity,transform] duration-300 motion-reduce:transition-none ${on ? "opacity-100 delay-300" : "translate-y-2 opacity-0"}`}>{words}</span>;
          })}
        </span>
        {href ? <span className="sr-only">See the certificate</span> : null}
      </span>
    </>
  );
  const pause = { onPointerEnter: () => setRest(true), onPointerLeave: () => setRest(false) };
  if (!href) return <div {...pause} className="flex items-center gap-2.5">{body}</div>;
  return <a {...pause} onFocus={() => setRest(true)} onBlur={() => setRest(false)} href={href} target="_blank" rel="noopener noreferrer" className="group flex items-center gap-2.5 rounded-md no-underline hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#02665e]">{body}</a>;
}
