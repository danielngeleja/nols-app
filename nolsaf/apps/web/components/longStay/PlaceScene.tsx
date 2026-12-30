"use client";

/*
 * The place, drawn from what the owner listed: nothing appears that is not on the
 * listing. Choosing a topic keeps its things bright, fades the rest and, on a phone,
 * slides the picture to them. Touching the house goes inside it (HouseInside.tsx).
 */
import { ScanSearch } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { HomeRoom } from "@/lib/homeRooms";
import type { PlaceTopic } from "@/lib/placeTopics";
import HouseFront, { frontOf, Person } from "./HouseFront";
import { toMiddle } from "@/lib/toMiddle";
import { useLively } from "@/lib/useLively";
import css from "./place-scene.module.css";

/** The opened house is only fetched when someone is about to touch it. */
const openHouse = () => import("./HouseInside"), HouseInside = lazy(openHouse);

const INK = "#02665e", MID = "#45aa99", SOFT = "#a4d7d0", PALE = "#e3f3ed", SKIN = "#8a5738", HAIR = "#2a1a12", DEEP = "#013a35", WARM = "#d99a5b";
const pen = { fill: "none", stroke: INK, strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** Where each topic is best seen from; those right of the building move with its width. */
const LOOK: Record<PlaceTopic, [x: number, moves: number]> = { relax: [215, 0], rooms: [600, 0.5], bath: [640, 0.8], supply: [640, 0.8], safety: [890, 1], services: [620, 0.5], arrive: [1010, 1] };

function Car({ x, color }: { x: number; color: string }) {
  return (
    <g transform={`translate(${x} 262)`}>
      <path d="M2 -8V-18Q2 -22 7 -23L14 -35Q16 -38 20 -38H40Q44 -38 47 -35L55 -24L64 -21Q68 -20 68 -16V-8Z" fill={color} />
      <path d="M17 -24L21 -33H30V-24ZM34 -24V-33H40Q42 -33 44 -31L49 -24Z" fill="#fff" />
      <circle cx="17" cy="-7" r="7" fill={DEEP} /><circle cx="53" cy="-7" r="7" fill={DEEP} /><circle cx="17" cy="-7" r="2.6" fill="#fff" /><circle cx="53" cy="-7" r="2.6" fill="#fff" />
    </g>
  );
}
function Tree({ x, y = 262, size = 1 }: { x: number; y?: number; size?: number }) {
  return <g transform={`translate(${x} ${y}) scale(${size})`}><path d="M0 0V-34M0 -18L9 -28" fill="none" stroke="#7a4a30" strokeWidth="5" strokeLinecap="round" /><g className={css.sway}><circle cy="-50" r="21" fill={MID} /><circle cx="-13" cy="-39" r="14" fill={MID} /><circle cx="14" cy="-37" r="14" fill="#76c2b7" /></g></g>;
}

export type SceneHome = { title: string; rooms: HomeRoom[]; /** Its floor, when the owner said. */ at: number | null; note?: string };
export default function PlaceScene({ items, homes, house, floors, on, onPick }: { items: Partial<Record<PlaceTopic, string[]>>; homes: SceneHome[]; /** One home on its own plot, not a block. */ house: boolean; floors: number; on: PlaceTopic | null; onPick: (topic: PlaceTopic) => void }) {
  const view = useRef<HTMLDivElement>(null), [which, setWhich] = useState(0), [inside, setInside] = useState<"no" | "loading" | "going" | "yes">("no");
  const drawing = useRef<HTMLDivElement>(null), track = useRef<HTMLElement>(null);
  /** Where along the street the phone is looking. */
  const slid = () => { const box = view.current; if (box && track.current) Object.assign(track.current.style, { width: `${(box.clientWidth / box.scrollWidth) * 100}%`, transform: `translateX(${(box.scrollLeft / box.clientWidth) * 100}%)` }); };
  useLively(drawing, `${on} ${which} ${inside === "yes"}`);
  const home = homes[which] ?? homes[0], rooms = home?.rooms, canEnter = Boolean(rooms?.length);
  const front = useMemo(() => frontOf({ rooms: rooms ?? [], items, house, floors, at: home?.at ?? null }), [rooms, items, house, floors, home?.at]);
  const more = front.width - 320, wide = 1200 + more, sky = Math.min(44, front.top - 62), tall = 330 - sky;
  const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    const box = view.current;
    if (!box || inside !== "no" || box.scrollWidth <= box.clientWidth) return;
    const [x, moves] = on ? LOOK[on] : [600, 0.5];
    box.scrollTo({ left: (box.scrollWidth * (x + moves * more)) / wide - box.clientWidth / 2, behavior: on && !still() ? "smooth" : "auto" });
    slid();
  }, [on, inside, more, wide]);
  // A topic that is not in the house is outside it.
  useEffect(() => { if (on && on !== "rooms" && on !== "bath") setInside("no"); }, [on]);
  useEffect(() => {
    if (inside !== "going") return;
    const wait = window.setTimeout(() => setInside("yes"), still() ? 0 : 480);
    return () => window.clearTimeout(wait);
  }, [inside]);

  const has = (topic: PlaceTopic, match: RegExp) => Boolean(items[topic]?.some((item) => match.test(item)));
  /** One thing in the picture, there only when the listing has it. */
  const part = (topic: PlaceTopic, match: RegExp, drawing: ReactNode) => has(topic, match) ? <g data-topic={topic} data-off={(on && on !== topic) || undefined} data-lit={on === topic || undefined} className={css.part} onClick={() => onPick(topic)}>{drawing}</g> : null;
  const parking = items.arrive?.find((item) => /parking/i.test(item)) ?? "", cars = Number(/(\d+) cars?/i.exec(parking)?.[1] ?? 2);

  const enter = () => { if (items.rooms) onPick("rooms"); setInside("loading"); openHouse().then(() => setInside((now) => (now === "loading" ? "going" : now)), () => setInside("no")); };
  const swap = homes.length > 1 ? <div className={css.homes} role="group" aria-label="Choose a home">{homes.map(({ title }, i) => <button key={i} type="button" aria-pressed={i === which} onClick={(event) => { setWhich(i); toMiddle(event.currentTarget); }}>{title}</button>)}</div> : null;
  if (inside === "yes" && home) return <>{swap}<Suspense fallback={<div className={css.wait} />}><HouseInside key={which} title={home.title} rooms={home.rooms} note={home.note} onLeave={() => setInside("no")} /></Suspense></>;

  return (
    <>{swap}<div className={css.scene}>
    <div ref={view} className={css.view} onScroll={slid}>
      <div ref={drawing} data-rest="" className={css.wide} data-going={inside === "going" || undefined} style={{ "--least": `${Math.round(wide * 0.68)}px`, "--x": `${((440 + front.width / 2) / wide) * 100}%`, "--y": `${((front.homeAt - 33 - sky) / tall) * 100}%` } as React.CSSProperties}>
        <svg viewBox={`0 ${sky} ${wide} ${tall}`} aria-hidden>
          <rect y={sky} width={wide} height={tall} fill="#eef8f5" /><circle cx={wide - 80} cy={sky + 48} r="20" fill="#f5c451" />
          <g transform={`translate(0 ${sky})`}><g className={css.cloud} fill="#fff"><path d="M120 78a15 15 0 0 1 3-30 22 22 0 0 1 42-5 17 17 0 0 1 20 35Z" /><path d="M880 66a12 12 0 0 1 2-24 18 18 0 0 1 34-4 14 14 0 0 1 16 28Z" /></g></g>
          {part("safety", /gated/i, <><path d={`M0 206H${1006 + more}V262H0Z`} fill="#d6ebe4" /><path d={`M0 206H${1006 + more}M0 224H${1006 + more}M0 243H${1006 + more}M60 206V224M180 206V224M300 206V224M120 224V243M240 224V243M360 224V243`} fill="none" stroke="#b5d8cd" strokeWidth="2" /><path transform={`translate(${more} 0)`} d="M1036 262V200M1092 262V200M1036 210H1092M1036 252H1092M1050 210V252M1064 210V252M1078 210V252" {...pen} /></>)}
          {part("safety", /electric fence/i, <><path d="M0 206V182M120 206V182M240 206V182M360 206V182M0 187H430M0 196H430" fill="none" stroke={MID} strokeWidth="2.4" /><path transform={`translate(${more} 0)`} d="M840 206V182M960 206V182M770 187H1000M770 196H1000" fill="none" stroke={MID} strokeWidth="2.4" /><path className={css.blink} d="M186 170L176 186H185L180 200L196 181H187L192 170Z" fill="#f5c451" stroke="#b98a22" strokeWidth="1.5" strokeLinejoin="round" /></>)}
          <rect y="262" width={wide} height="30" fill="#cfe6de" /><rect y="288" width={wide} height="42" fill="#dbe4e1" />
          {part("arrive", /road/i, <path d={`M0 288H${wide}V330H0Z`} fill="#b9cbc5" />)}<path d={`M20 309H${wide}`} stroke="#fff" strokeWidth="3" strokeDasharray="34 26" />

          {part("relax", /garden|courtyard/i, <><Tree x={22} /><Tree x={70} size={0.75} /><path d="M104 262q4 -14 8 0M116 262q4 -18 8 0M400 262q4 -14 8 0M411 262q4 -18 8 0" fill="none" stroke={MID} strokeWidth="3" strokeLinecap="round" /><circle cx="120" cy="247" r="3.5" fill="#f5c451" /><circle cx="415" cy="247" r="3.5" fill="#f5c451" /></>)}
          {part("relax", /pool/i, <><path d="M50 262H190L204 284H34Z" fill="#8fd0e6" stroke="#fff" strokeWidth="4" strokeLinejoin="round" /><path className={css.ripple} d="M58 274q8 -5 16 0t16 0M130 271q8 -5 16 0t16 0" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /><g className={css.swim}><circle cx="108" cy="266" r="6.5" fill={SKIN} /><path d="M101.500 266A6.500 6.500 0 0 1 114.500 265Q108 262 101.500 266Z" fill={HAIR} /><path d="M115 272Q124 262 130 272" fill="none" stroke={SKIN} strokeWidth="4.500" strokeLinecap="round" /></g><path d="M176 268V246Q176 241 181 241M188 268V246Q188 241 193 241" fill="none" stroke={INK} strokeWidth="2.600" strokeLinecap="round" /></>)}
          {part("relax", /court(?!yard)/i, <><path d="M298 262V176" stroke={INK} strokeWidth="5" strokeLinecap="round" /><rect x="278" y="164" width="9" height="36" rx="2" fill="#fff" stroke={INK} strokeWidth="3" /><path d="M287 176H298M260 192H278M262 192L265 208H274L277 192" {...pen} strokeWidth={2.6} /><Person x={236} y={262} shirt={WARM}><path d="M3 -36L14 -46" stroke={SKIN} strokeWidth="4.500" strokeLinecap="round" /></Person><circle className={css.ball} cx="254" cy="209" r="7.500" fill={WARM} stroke="#7a4a30" strokeWidth="1.500" /></>)}
          {part("relax", /play area/i, <><path d="M322 262L334 198H382L394 262M334 198L340 262M382 198L376 262" {...pen} strokeWidth={4} /><g className={css.swing}><path d="M350 198V240M366 198V240" stroke={MID} strokeWidth="2" /><rect x="345" y="239" width="26" height="4" rx="2" fill={INK} /><circle cx="358" cy="211" r="6" fill={SKIN} /><path d="M352 211A6 6 0 0 1 364 210Q358 207 352 211Z" fill={HAIR} /><rect x="352" y="217" width="12" height="18" rx="5" fill="#f5c451" /><path d="M356 236L361 251M361 236L367 250" stroke={DEEP} strokeWidth="4" strokeLinecap="round" /></g></>)}
          {part("relax", /barbecue/i, <><path d="M410 236H436Q434 250 423 250Q412 250 410 236ZM416 249L411 262M430 249L435 262" fill={DEEP} stroke={DEEP} strokeWidth="3" strokeLinejoin="round" /><path className={css.steam} d="M418 230q-4 -5 0 -10t0 -10M428 230q-4 -5 0 -10t0 -10" {...pen} stroke={SOFT} /></>)}

          <HouseFront front={front} on={on} bars={has("safety", /burglar/i)} onTopic={onPick} onHome={canEnter ? enter : null} />
          <g transform={`translate(${more / 2} ${front.top - 58})`}>
            {part("supply", /solar|power/i, <path d="M456 51L472 24H528L512 51ZM490.500 24L484 51M463 38H520" fill="#5a9db1" stroke={DEEP} strokeWidth="2.400" strokeLinejoin="round" />)}
            {part("supply", /water tank/i, <><path d="M556 51V44M590 51V44" stroke={INK} strokeWidth="4" /><rect x="550" y="12" width="46" height="33" rx="5" fill={MID} /><path d="M550 22H596M550 32H596" stroke={INK} strokeWidth="2" /><rect x="565" y="6" width="16" height="7" rx="2" fill={INK} /></>)}
            {part("supply", /fibre|internet|wi-?fi/i, <><path d="M640 51V32" stroke={INK} strokeWidth="3" strokeLinecap="round" /><path className={css.wave} d="M632 27Q640 18 648 27M625 20Q640 4 655 20" {...pen} stroke={MID} /><circle cx="640" cy="32" r="3.500" fill={INK} /></>)}
            {part("safety", /alarm/i, <><path d="M700 51V40Q700 32 709 32Q718 32 718 40V51Z" fill="#c4553d" /><path className={css.blink} d="M709 26V18M694 33L687 27M724 33L731 27" stroke="#c4553d" strokeWidth="3" strokeLinecap="round" /></>)}
          </g>
          {part("relax", /balcony|terrace|patio/i, <g transform={`translate(0 ${front.homeAt - 192})`}><path d="M408 190H440M408 166H440M410 166V190M418 166V190M426 166V190M434 166V190" {...pen} strokeWidth={2.6} /><rect x="404" y="189" width="38" height="5" rx="2" fill={INK} /><path d="M418 164q-7 -5 -5 -13M418 164q1 -9 7 -12" {...pen} stroke={MID} /></g>)}
          {part("rooms", /air condition/i, <g transform={`translate(${440 + front.width} ${front.homeAt - 40})`}><rect x="3" y="0" width="20" height="24" rx="2" fill="#fff" stroke={INK} strokeWidth="2.4" /><circle cx="13" cy="12" r="6.500" fill={PALE} stroke={MID} strokeWidth="2" /><path d="M13 7V17M8 12H18" stroke={MID} strokeWidth="1.800" /></g>)}
          <g transform={`translate(${more} 0)`}>
          {part("services", /rubbish/i, <><path d="M790 285L786 262H812L808 285Z" fill={MID} /><path d="M784 261H814M795 256H803" {...pen} /></>)}

          {part("supply", /borehole|running water/i, <><path d="M776 262V234Q776 228 782 228H794V236M768 262H784M776 240L764 232" {...pen} stroke="#2f7f9c" strokeWidth={4} /><path className={css.drops} d="M794 241V247M794 252V258" stroke="#5aaccb" strokeWidth="3" strokeLinecap="round" /></>)}
          {part("supply", /meter|luku/i, <><rect x="764" y="206" width="22" height="20" rx="3" fill="#fff" stroke={INK} strokeWidth="2.400" /><path d="M769 212H781" stroke={MID} strokeWidth="4" /><circle className={css.blink} cx="775" cy="220" r="2.400" fill="#c98a12" /></>)}
          {part("supply", /generator/i, <><g className={css.hum}><rect x="806" y="232" width="44" height="26" rx="4" fill="#f5c451" stroke={DEEP} strokeWidth="2.600" /><path d="M814 240V250M820 240V250M826 240V250M840 232V224H846" stroke={DEEP} strokeWidth="2.600" fill="none" strokeLinecap="round" /></g><path d="M810 261H846" stroke={DEEP} strokeWidth="4" /></>)}
          {part("arrive", /parking/i, <>{Array.from({ length: Math.min(Math.max(cars, 1), 2) }, (_, i) => <Car key={i} x={860 + i * 72} color={i ? INK : WARM} />)}{/covered/i.test(parking) ? <><path d="M858 262V206M1000 262V206" stroke={INK} strokeWidth="4" /><path d="M850 206L858 194H1000L1008 206Z" fill={MID} /></> : <><path d="M1002 262V218" stroke={INK} strokeWidth="3" /><rect x="990" y="196" width="24" height="24" rx="4" fill={INK} /><path d="M999 214V202H1004Q1008 202 1008 205.500Q1008 209 1004 209H999" fill="none" stroke="#fff" strokeWidth="2.600" /></>}</>)}
          {part("safety", /guard/i, <><path d="M1008 262V202H1036V262Z" fill="#fff" stroke={INK} strokeWidth="3" /><path d="M1002 202L1010 192H1034L1042 202Z" fill={INK} /><Person x={1022} y={262} shirt={DEEP}><path d="M-7 -51H9L6 -56H-5Z" fill={INK} /></Person><path d="M1008 236H1036V262H1008Z" fill={PALE} stroke={INK} strokeWidth="3" /></>)}
          {part("safety", /cctv|camera/i, <g transform={`translate(0 ${Math.max(0, front.top - 116)})`}><path className={css.scan} d="M776 141L850 170L836 206Z" fill="#f5c451" /><path d="M760 132H770" stroke={INK} strokeWidth="4" /><path d="M766 127L786 134L782 145L762 138Z" fill={DEEP} /></g>)}
          {part("arrive", /shops/i, <><rect x="1106" y="214" width="84" height="48" fill="#fff" stroke={INK} strokeWidth="3" /><path d="M1100 198H1196V212Q1188 220 1180 212Q1172 220 1164 212Q1156 220 1148 212Q1140 220 1132 212Q1124 220 1116 212Q1108 220 1100 212Z" fill={WARM} /><path d="M1118 262V232H1138V262" fill={SOFT} stroke={INK} strokeWidth="2.400" /><rect x="1148" y="230" width="32" height="18" fill="#dcf0f7" stroke={MID} strokeWidth="2.400" /></>)}
          {part("arrive", /transport/i, <g className={css.bus}><path d="M0 316V280Q0 272 8 272H102Q114 272 116 284L120 298V316Z" fill="#028a7a" /><path d="M9 281H30V295H9ZM36 281H57V295H36ZM63 281H84V295H63ZM90 281H104Q108 281 110 288L112 295H90Z" fill="#fff" /><path d="M0 303H120" stroke="#f5c451" strokeWidth="4" /><circle cx="26" cy="317" r="8.500" fill={DEEP} /><circle cx="96" cy="317" r="8.500" fill={DEEP} /><circle cx="26" cy="317" r="3" fill="#fff" /><circle cx="96" cy="317" r="3" fill="#fff" /></g>)}
          </g>
        </svg>
      </div>
    </div>
    {canEnter ? <button type="button" className={css.enter} aria-busy={inside === "loading" || undefined} onPointerEnter={() => void openHouse().catch(() => {})} onFocus={() => void openHouse().catch(() => {})} onClick={enter}><ScanSearch aria-hidden />Look inside</button> : null}
    </div><div className={css.track} aria-hidden><b ref={track} /></div></>
  );
}
