"use client";

// One guest, followed through the hotel. Every step is something NRMS really does:
// a booking closes its nights, a room order reaches the kitchen, the store and the bill,
// checkout asks for the room to be cleaned, and the night audit locks the day.
// Touch a step to read it; visitors who prefer reduced motion move it themselves.
import type { CSSProperties } from "react";
import { Boxes, BrushCleaning, CalendarCheck, CookingPot, DoorOpen, LockKeyhole, LogOut, Pause, Play, WalletCards, type LucideIcon } from "lucide-react";
import useGentleTurn from "@/components/home/useGentleTurn";
import useSwipe from "./useSwipe";
import { useState } from "react";
import css from "./live-hotel.module.css";

type Part = "desk" | "food" | "store" | "clean" | "money";
const PARTS: Array<{ key: Part; name: string; Icon: LucideIcon; rest: string }> = [
  { key: "desk", name: "Reception", Icon: DoorOpen, rest: "Nobody waiting" },
  { key: "food", name: "Restaurant", Icon: CookingPot, rest: "No new orders" },
  { key: "store", name: "Store", Icon: Boxes, rest: "18 kg of fish" },
  { key: "clean", name: "Housekeeping", Icon: BrushCleaning, rest: "Room 204 is ready" },
  { key: "money", name: "Money", Icon: WalletCards, rest: "Day is open" },
];

/** What each part shows from a step on, until a later step says something else. */
const STEPS: Array<{ name: string; Icon: LucideIcon; day: number; tells: string; says: Partial<Record<Part, string>> }> = [
  { name: "Books", Icon: CalendarCheck, day: 0, tells: "Amina books room 204 on NoLSAF. Those nights close for everyone else.", says: { desk: "Amina comes on Tuesday", money: "3 nights paid" } },
  { name: "Arrives", Icon: DoorOpen, day: 1, tells: "Reception sees that 204 is clean, and checks her in.", says: { desk: "Amina is in 204", clean: "204 has a guest" } },
  { name: "Eats", Icon: CookingPot, day: 2, tells: "She scans the code in her room. The kitchen, the store and her bill all know.", says: { food: "2 dinners for 204", store: "17 kg of fish", money: "TZS 45,000 on her bill" } },
  { name: "Leaves", Icon: LogOut, day: 4, tells: "She pays by mobile money. Only then can 204 be checked out, and cleaning is asked for.", says: { desk: "Amina has left", food: "No new orders", clean: "Clean room 204", money: "Dinner paid, nothing owed" } },
  { name: "Day closes", Icon: LockKeyhole, day: 4, tells: "The day is counted, balanced and locked. Nobody can change it quietly later.", says: { desk: "Nobody waiting", clean: "Room 204 is ready", money: "Balanced and locked" } },
];

const SOURCES = [{ key: "nolsaf", name: "NoLSAF" }, { key: "booking", name: "Travel agents" }, { key: "airbnb", name: "Airbnb" }, { key: "walkin", name: "Walk-in" }] as const;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const ROOMS: Array<{ room: string; stays: Array<[from: number, nights: number, who: (typeof SOURCES)[number]["key"]]> }> = [
  { room: "201", stays: [[0, 2, "booking"], [3, 2, "walkin"]] },
  { room: "202", stays: [[1, 3, "airbnb"]] },
  { room: "203", stays: [[0, 1, "walkin"], [2, 3, "nolsaf"]] },
  { room: "204", stays: [[1, 3, "nolsaf"]] },
  { room: "205", stays: [[0, 3, "nolsaf"], [3, 2, "booking"]] },
];

// Lines for wide screens: each starts at the middle of its row and meets the calendar.
const SOURCE_Y = [66, 142, 218, 294], PART_Y = [36, 108, 180, 252, 324], MID = 180;
const bend = (y: number, out: boolean) => {
  const turn = y === MID ? "" : `H28 Q36 ${out ? MID : y} 36 ${out ? MID + Math.sign(y - MID) * 8 : y + Math.sign(MID - y) * 8} V${out ? y - Math.sign(y - MID) * 8 : MID - Math.sign(MID - y) * 8} Q36 ${out ? y : MID} 44 ${out ? y : MID} `;
  return out ? `M0 ${MID} ${turn}H72` : `M0 ${y} ${turn}H72`;
};

export default function LiveHotel() {
  const [stopped, setStopped] = useState(false);
  const { root, step, setStep, setHeld } = useGentleTurn<HTMLDivElement>(stopped ? 1 : STEPS.length, 4600);
  const swipe = useSwipe((by) => { setStep((i) => (i + by + STEPS.length) % STEPS.length); setStopped(true); });
  const now = STEPS[step];
  const word = (part: (typeof PARTS)[number]) => STEPS.slice(0, step + 1).reduce((last, one) => one.says[part.key] ?? last, part.rest);
  const pick = (i: number) => { setStep(i); setStopped(true); };

  return (
    <div ref={root} {...swipe} className={css.hotel} onPointerEnter={(e) => { if (e.pointerType === "mouse") setHeld(true); }} onPointerLeave={() => setHeld(false)}>
      <div className={css.road} role="group" aria-label="One guest's stay, step by step">
        {STEPS.map(({ name, Icon }, i) => (
          <button key={name} type="button" className={css.stop} data-at={i === step ? "now" : i < step ? "done" : "next"} aria-pressed={i === step} onClick={() => pick(i)}>
            <span><Icon size={18} aria-hidden /></span>{name}
          </button>
        ))}
      </div>
      <p className={css.tells} aria-live={stopped ? "polite" : "off"}><span key={step}>{now.tells}</span></p>

      <div className={css.stage}>
        <ul className={css.sources} aria-label="Where bookings come from">
          {SOURCES.map(({ key, name }) => <li key={key} data-who={key} data-lit={step === 0}><i />{name}<small>{key === "nolsaf" ? "booked" : "204 closed"}</small></li>)}
        </ul>
        <svg className={css.wires} viewBox="0 0 72 360" aria-hidden>
          {SOURCES.map(({ key }, i) => <path key={key} d={bend(SOURCE_Y[i], false)} />)}
          {step === 0 && SOURCES.map(({ key }, i) => <path key={key} className={css.flow} data-back={key !== "nolsaf"} pathLength={100} d={bend(SOURCE_Y[i], false)} />)}
        </svg>
        <div className={css.drop} data-lit={step === 0} aria-hidden />

        <div className={css.calendar} role="img" aria-label="Example room calendar for one week, with bookings from every source on it">
          <div className={css.days}><b>Rooms</b>{DAYS.map((day, i) => <span key={day} data-today={i === now.day}>{day}</span>)}</div>
          {ROOMS.map(({ room, stays }) => (
            <div key={room} className={css.row} data-hers={room === "204"}>
              <b>{room}</b>
              <div className={css.nights}>
                <em style={{ "--day": now.day } as CSSProperties} />
                {stays.map(([from, nights, who]) => (
                  <span key={from} data-who={who} data-hers={room === "204"} data-over={room === "204" && step > 2} style={{ left: `${from * 20}%`, width: `${nights * 20}%` }}><i key={room === "204" && step === 0 ? "new" : "kept"}>{room === "204" ? "Amina" : ""}</i></span>
                ))}
              </div>
            </div>
          ))}
        </div>

        <svg className={css.wires} viewBox="0 0 72 360" aria-hidden>
          {PARTS.map(({ key }, i) => <path key={key} d={bend(PART_Y[i], true)} />)}
          {PARTS.map(({ key }, i) => now.says[key] ? <path key={`${step}${key}`} className={css.flow} pathLength={100} d={bend(PART_Y[i], true)} /> : null)}
        </svg>
        <div className={css.drop} data-lit={step > 0} aria-hidden />

        <ul className={css.parts} aria-label="Who knows about it">
          {PARTS.map((part) => {
            const lit = Boolean(now.says[part.key]), text = word(part);
            return <li key={part.key} data-lit={lit}><span><part.Icon size={19} aria-hidden /></span><div><b>{part.name}</b><small key={text}>{text}</small></div></li>;
          })}
        </ul>
      </div>

      <div className={css.foot}>
        <small>An example hotel<span> · Slide to move</span></small>
        <button type="button" onClick={() => setStopped((on) => !on)}>{stopped ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}{stopped ? "Play" : "Stop"}</button>
      </div>
    </div>
  );
}
