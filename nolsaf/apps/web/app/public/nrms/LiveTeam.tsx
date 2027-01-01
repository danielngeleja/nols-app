"use client";

// The hotel as an organisation: owner, manager, teams, and the one line that joins them.
// Each message is one NRMS really carries (group stays, room status, room bills, goods asked
// for and sent, shift sign-off, night audit). Cleaning is a list, not a staff role, so it is named so.
import { useState, type CSSProperties } from "react";
import { Boxes, BriefcaseBusiness, BrushCleaning, ConciergeBell, CookingPot, Crown, Mail, Martini, Pause, Play, UserCheck, type LucideIcon } from "lucide-react";
import useGentleTurn from "@/components/home/useGentleTurn";
import useSwipe from "./useSwipe";
import css from "./live-team.module.css";

type Who = "owner" | "manager" | "sales" | "desk" | "clean" | "food" | "bar" | "store";
const PEOPLE: Array<{ key: Who; name: string; Icon: LucideIcon; work: string }> = [
  { key: "owner", name: "Owner", Icon: Crown, work: "Sees the whole hotel" },
  { key: "manager", name: "Manager", Icon: UserCheck, work: "Approves and signs" },
  { key: "sales", name: "Sales", Icon: BriefcaseBusiness, work: "Groups and agencies" },
  { key: "desk", name: "Reception", Icon: ConciergeBell, work: "Guests and bills" },
  { key: "clean", name: "Cleaning list", Icon: BrushCleaning, work: "Which room is ready" },
  { key: "food", name: "Restaurant", Icon: CookingPot, work: "Food orders" },
  { key: "bar", name: "Bar", Icon: Martini, work: "Drink orders" },
  { key: "store", name: "Store", Icon: Boxes, work: "Goods in and out" },
];
const NEWS: Array<{ from: Who; to: Who; says: string }> = [
  { from: "sales", to: "desk", says: "Group of 12 on Friday" },
  { from: "desk", to: "clean", says: "204 left, clean it" },
  { from: "clean", to: "desk", says: "204 is ready" },
  { from: "food", to: "desk", says: "Dinner on 204's bill" },
  { from: "bar", to: "manager", says: "We need 4 crates" },
  { from: "manager", to: "store", says: "Approved, 4 crates" },
  { from: "store", to: "bar", says: "4 crates sent" },
  { from: "desk", to: "manager", says: "Cash counted, sign it" },
  { from: "manager", to: "owner", says: "Day closed, balanced" },
];
const TEAMS = 6;
const row = (who: Who) => PEOPLE.findIndex(({ key }) => key === who);
const named = (who: Who) => PEOPLE[row(who)].name;
/** Where somebody's line leaves them, across (in %) and down (in px, see the heights in the CSS). */
const across = (who: Who) => row(who) < 2 ? 50 : ((row(who) - 2 + .5) / TEAMS) * 100;
const LINE = 244, down = (who: Who) => who === "owner" ? 72 : who === "manager" ? 188 : 292;

export default function LiveTeam() {
  const [stopped, setStopped] = useState(false);
  const { root, step, setStep, setHeld } = useGentleTurn<HTMLDivElement>(stopped ? 1 : NEWS.length, 4400);
  const swipe = useSwipe((by) => { setStep((i) => (i + by + NEWS.length) % NEWS.length); setStopped(true); });
  const { from, to, says } = NEWS[step], up = to === "owner";
  const [x1, x2, r1, r2] = [across(from), across(to), row(from), row(to)];
  /** The next message this person is part of. */
  const ask = (who: Who) => {
    const order = NEWS.map((_, i) => (step + 1 + i) % NEWS.length);
    setStep(order.find((i) => NEWS[i].from === who || NEWS[i].to === who) ?? step);
    setStopped(true);
  };

  return (
    <div ref={root} {...swipe} className={css.team} onPointerEnter={(e) => { if (e.pointerType === "mouse") setHeld(true); }} onPointerLeave={() => setHeld(false)}>
      <p className={css.now} aria-live={stopped ? "polite" : "off"}><span key={step}><b>{named(from)}</b><i aria-label="tells" /><b>{named(to)}</b></span></p>

      <div className={css.board}>
        <div className={css.lines} aria-hidden>
          <i className={css.trunk} style={{ top: 72, height: 44 }} /><i className={css.trunk} style={{ top: 188, height: 56 }} />
          <i className={css.bar} />
          {PEOPLE.slice(2).map(({ key }) => <i key={key} className={css.drop} style={{ left: `${across(key)}%` }} />)}
        </div>

        {/* The light goes first along the road, then the message itself arrives. */}
        <div key={step} className={css.trip} data-up={up} aria-hidden style={{ "--x1": `${x1}%`, "--x2": `${x2}%`, "--y1": `${up ? 116 : down(from)}px`, "--y2": `${down(to)}px`, "--line": `${LINE}px`, "--r1": r1, "--r2": r2 } as CSSProperties}>
          {up ? null : <>
            <i className={css.leave} data-way={down(from) > LINE ? "up" : "down"} style={{ left: `${x1}%`, top: Math.min(down(from), LINE), height: Math.abs(down(from) - LINE) }} />
            <i className={css.cross} data-way={x2 > x1 ? "right" : "left"} style={{ left: `${Math.min(x1, x2)}%`, width: `${Math.abs(x2 - x1)}%` }} />
          </>}
          <i className={css.reach} data-way={up || down(to) < LINE ? "up" : "down"} style={{ left: `${x2}%`, top: up ? 72 : Math.min(down(to), LINE), height: up ? 44 : Math.abs(down(to) - LINE) }} />
          <i className={css.rail} data-way={r2 > r1 ? "down" : "up"} style={{ "--top": Math.min(r1, r2), "--long": Math.abs(r2 - r1) } as CSSProperties} />
          <span className={css.packet}><Mail size={15} /><em>{says}</em></span>
        </div>

        {PEOPLE.map(({ key, name, Icon, work }) => {
          const part = key === from ? "from" : key === to ? "to" : undefined;
          return (
            <button key={key} type="button" className={css.one} data-who={key} data-part={part} onClick={() => ask(key)}>
              <span><Icon size={21} aria-hidden /></span>
              <div><b>{name}</b><span className={css.says}>{part === "to" ? <small key={`old${step}`} className={css.old} aria-hidden>{work}</small> : null}<small key={part ? `${step}${part}` : "work"}>{part ? says : work}</small></span></div>
            </button>
          );
        })}
      </div>

      <div className={css.foot}>
        <small>Choose anyone to see their news<span> · Slide to move</span></small>
        <button type="button" onClick={() => setStopped((on) => !on)}>{stopped ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}{stopped ? "Play" : "Stop"}</button>
      </div>
    </div>
  );
}
