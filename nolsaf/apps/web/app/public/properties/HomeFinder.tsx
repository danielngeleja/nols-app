"use client";

/**
 * Looking for a home is choosing its size, not a room. Once only homes are being
 * searched, the chosen kind moves to the front of its own row and the sizes unfold
 * from it, each drawn as a tiny plan with that many rooms. It takes the place of
 * the kinds of stay, line for line, so nothing around it moves. A size nobody has
 * cannot be picked, and picking the chosen one again goes back to any size.
 */
import { motion, useReducedMotion } from "framer-motion";
import { CarFront, ShieldCheck, WashingMachine, Waves, X, type LucideIcon } from "lucide-react";
import { HOME_SIZES } from "@/lib/homeSizes";

export const HOME_EXTRAS: Array<{ tag: string; label: string; Icon: LucideIcon }> = [
  { tag: "Free parking", label: "Parking", Icon: CarFront },
  { tag: "Laundry", label: "Laundry", Icon: WashingMachine },
  { tag: "Pool", label: "Pool", Icon: Waves },
  { tag: "24h security", label: "Security", Icon: ShieldCheck },
];
const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white";
const WALLS: Record<string, string> = { "1": "", "2": "M8 2v12", "3": "M8 2v6M2 8h12", "4": "M8 2v12M2 8h12", "0": "M8 2v6H2" };

/** A home seen from above, with its rooms. */
function MiniPlan({ size }: { size: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="h-3.5 w-3.5 flex-none" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {size === "0" ? <path d="M2 2h6v6H2z" fill="currentColor" stroke="none" /> : null}
      <rect x="2" y="2" width="12" height="12" rx="1.8" /><path d={WALLS[size]} />
    </svg>
  );
}

export default function HomeFinder({ name, layoutId, size, sizes, extras, onSize, onExtra, onLeave }: {
  /** What is being looked for: "Apartment". */
  name: string;
  /** Shared with the button that was pressed, so it is seen moving here. */
  layoutId: string;
  size: string;
  /** Places per size; undefined until they are known. */
  sizes?: Record<string, number>;
  extras: string[];
  onSize: (value: string) => void;
  onExtra: (tag: string) => void;
  onLeave: () => void;
}) {
  const still = !!useReducedMotion();
  const unfold = (index: number) => ({
    initial: still ? false as const : { opacity: 0, x: -18 },
    animate: { opacity: 1, x: 0 },
    transition: still ? { duration: 0 } : { delay: 0.08 + index * 0.035, duration: 0.28, ease: [0.22, 0.8, 0.24, 1] as const },
  });

  return (
    <div className="flex w-max items-center gap-1.5 [&_*]:box-border">
      <div className="flex h-8 items-center rounded-md bg-black/30">
        <motion.button
          layoutId={layoutId}
          type="button"
          onClick={onLeave}
          aria-label={`${name}. Leave, and see every kind of stay`}
          transition={still ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 38 }}
          className={`relative z-10 flex h-8 flex-none cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border-0 bg-white pl-3 pr-2 text-[12.5px] font-bold text-[#02665e] [font-family:inherit] ${FOCUS}`}
        >
          {name}<X className="h-3.5 w-3.5 opacity-60" aria-hidden />
        </motion.button>
        <div role="group" aria-label="Bedrooms" className="flex px-1">
          {HOME_SIZES.map((option, index) => {
            const on = size === option.value, count = sizes ? sizes[option.value] ?? 0 : null;
            const room = option.value === "0";
            return (
              <motion.button
                key={option.value}
                {...unfold(index)}
                type="button"
                aria-pressed={on}
                aria-label={count == null ? option.name : `${option.name}, ${count} ${count === 1 ? "place" : "places"}`}
                disabled={count === 0 && !on}
                onClick={() => onSize(on ? "" : option.value)}
                className={`relative flex h-8 cursor-pointer items-center justify-center whitespace-nowrap border-0 bg-transparent px-2 text-[12.5px] font-semibold [font-family:inherit] transition-colors duration-200 xl:px-2.5 ${FOCUS} disabled:cursor-default disabled:text-white/30 ${on ? "text-[#053b35]" : "text-white/90 hover:text-emerald-300 disabled:hover:text-white/30"}`}
              >
                {on ? <motion.span layoutId="home-size" aria-hidden transition={still ? { duration: 0 } : { type: "spring", stiffness: 460, damping: 36 }} className="absolute inset-x-0 inset-y-[3px] rounded bg-emerald-300" /> : null}
                <span className="relative flex items-center gap-1.5">
                  <MiniPlan size={option.value} />
                  <span className="xl:hidden">{room ? "Room" : `${option.label}${option.value === "4" ? " " : "-"}bed`}</span>
                  <span className="hidden xl:inline">{room ? option.label : `${option.label} bedroom${option.value === "1" ? "" : "s"}`}</span>
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>
      <div role="group" aria-label="Must have" className="flex gap-1.5">
        {HOME_EXTRAS.map(({ tag, label, Icon }, index) => {
          const on = extras.includes(tag);
          return (
            <motion.button key={tag} {...unfold(HOME_SIZES.length + index)} type="button" aria-pressed={on} onClick={() => onExtra(tag)} className={`flex h-8 flex-none cursor-pointer items-center gap-1.5 rounded-md border-0 px-2.5 text-[12.5px] font-semibold [font-family:inherit] transition-colors duration-200 ${FOCUS} ${on ? "bg-emerald-300 text-[#053b35]" : "bg-transparent text-white/75 hover:bg-white/10 hover:text-white"}`}>
              <Icon className="h-3.5 w-3.5 flex-none" aria-hidden />{label}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
