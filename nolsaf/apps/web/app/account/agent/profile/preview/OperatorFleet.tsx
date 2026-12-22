"use client";

/**
 * Vehicles, answered the way a traveller asks: "will we all fit?". They set how
 * many are coming, the people board, and the vehicles they need pull forward.
 * The seats come from the operator; which vehicle turns up is theirs to confirm,
 * and the card says so.
 */
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { Minus, Plus, ShieldCheck, User, type LucideIcon } from "lucide-react";
import { fleetSeats, seatGroup } from "./seatGroup";

const CSS = `
.of, .of * { box-sizing: border-box; }
.of-cab { transition: transform .6s cubic-bezier(.22,.8,.24,1), border-color .35s ease, background-color .35s ease, opacity .35s ease; }
.of-cab[data-used="true"] { transform: translateX(10px); border-color: #02665e; background-color: #eef6f2; }
.of-light { opacity: 0; transition: opacity .3s ease .35s; }
.of-cab[data-used="true"] .of-light { opacity: 1; }
@keyframes of-board { from { opacity: 0; transform: translateX(-44px) scale(.5); } 60% { opacity: 1; } to { opacity: 1; transform: none; } }
.of-person { animation: of-board .5s cubic-bezier(.22,.8,.24,1) calc(var(--k) * .045s) backwards; }
@keyframes of-drive { from { opacity: 0; transform: translateX(-90px); } to { opacity: 1; transform: none; } }
@keyframes of-swap { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.of-answer { animation: of-swap .35s ease both; }
.of[data-motion="wait"] .of-bay, .of[data-motion="wait"] .of-kit { opacity: 0; }
.of[data-motion="play"] .of-bay { animation: of-drive .8s cubic-bezier(.16,.84,.3,1) calc(var(--k) * .09s) backwards; }
.of[data-motion="play"] .of-kit { animation: of-swap .4s ease calc(.5s + var(--k) * .05s) backwards; }
@media (prefers-reduced-motion: reduce) { .of * { animation: none !important; transition: none !important; } }
`;

export type FleetRow = {
  id: string; name: string; Icon: LucideIcon; water: boolean; count: number; seats: number;
  modes: Array<{ label: string; hint: string }>;
  /** Who the vehicle belongs to, when the operator said. */
  owner: { label: string; strong: boolean } | null;
};

/** Vehicles drawn per line before the rest become a number. */
const DRAWN = 4;
const MOST_PEOPLE = 60;

export default function OperatorFleet({ rows, kit }: { rows: FleetRow[]; kit: Array<{ name: string; Icon: LucideIcon }> }) {
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const [motion, setMotion] = useState<"still" | "wait" | "play">("still");
  const total = fleetSeats(rows);
  const most = Math.min(total, MOST_PEOPLE);
  const [wanted, setWanted] = useState(2);
  const people = Math.max(1, Math.min(wanted, most));
  // Counted from the latest value, so quick taps are never lost.
  const change = (by: number) => setWanted((now) => Math.max(1, Math.min(now + by, most)));

  useEffect(() => {
    const box = root.current;
    if (!box || typeof IntersectionObserver === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) { setMotion("wait"); return; }
      watch.disconnect();
      setMotion("play");
    }, { threshold: 0.2 });
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  const plan = total ? seatGroup(rows, people) : rows.map(() => []);
  const using = plan.reduce((sum, line) => sum + line.length, 0);
  const spare = plan.reduce((sum, line, n) => sum + line.length * rows[n].seats, 0) - people;
  const answer = using === 1
    ? people === 1 ? "Your seat is here" : "You all fit in one"
    : `You need ${using} vehicles`;
  const units = rows.reduce((sum, row) => sum + row.count, 0);

  return (
    <section ref={root} data-motion={motion} aria-labelledby={`${id}-title`} className="of min-w-0 overflow-clip rounded-2xl border border-solid border-slate-200 bg-white">
      <style>{CSS}</style>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pb-4 pt-5 sm:px-6">
        <h2 id={`${id}-title`} className="m-0 text-[19px] font-bold leading-tight tracking-tight text-slate-950">{rows.length ? "Will your group fit?" : "What they bring"}</h2>
        {units ? <span className="text-[13px] tabular-nums text-slate-600">{units} vehicle{units === 1 ? "" : "s"}{total ? `, ${total} seats` : ""}</span> : null}
      </div>

      {rows.length ? (
        <div className={`grid ${total ? "md:grid-cols-[228px_minmax(0,1fr)]" : ""}`}>
          {total ? (
            <div className="flex bg-[#053b35] text-white">
              {/* With a long fleet the counter stays in view beside it. */}
              <div className="flex w-full items-center justify-between gap-4 px-4 py-4 sm:px-6 md:sticky md:top-24 md:my-auto md:flex-col md:items-start md:gap-5 md:py-6">
              <div role="group" aria-label="Number of travellers" className="flex items-center gap-3">
                <Step label="One traveller fewer" off={people <= 1} onClick={() => change(-1)} Icon={Minus} />
                <span className="grid min-w-[52px] justify-items-center"><span key={people} className="of-answer text-[40px] font-bold leading-none tracking-tight tabular-nums">{people}</span><span className="mt-1 text-[12.5px] text-white/80">{people === 1 ? "traveller" : "travellers"}</span></span>
                <Step label="One traveller more" off={people >= most} onClick={() => change(1)} Icon={Plus} />
              </div>
              <div aria-live="polite" className="min-w-0">
                <p key={answer} className="of-answer m-0 text-[17px] font-bold leading-tight">{answer}</p>
                <p className="m-0 mt-1 text-[13px] leading-snug text-white/80">{people >= total ? "That is every seat they listed" : spare > 0 ? `${spare} seat${spare === 1 ? "" : "s"} to spare` : "Every seat taken"}</p>
              </div>
              </div>
            </div>
          ) : null}

          <ul className="m-0 grid min-w-0 list-none content-center border-0 border-y border-solid border-slate-100 p-0">
            {rows.map((row, n) => {
              const line = plan[n];
              const drawn = row.seats ? Math.min(row.count, Math.max(row.seats > 14 ? 2 : DRAWN, line.length)) : 0;
              const before = rows.slice(0, n).reduce((sum, other) => sum + Math.min(other.count, DRAWN), 0);
              return (
                <li key={row.id} className={`min-w-0 px-4 py-4 sm:px-6 ${n ? "border-0 border-t border-solid border-slate-100" : ""}`}>
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <h3 className="m-0 flex items-center gap-2 text-[15px] font-bold leading-tight text-slate-950">{row.seats ? null : <row.Icon className="h-[18px] w-[18px] text-[#02665e]" aria-hidden />}{row.name}</h3>
                    <span className="text-[13px] tabular-nums text-slate-600">{row.count} vehicle{row.count === 1 ? "" : "s"}{row.seats ? `, ${row.seats} seat${row.seats === 1 ? "" : "s"}${row.count > 1 ? " each" : ""}` : ""}</span>
                  </div>
                  {drawn ? (
                    <div aria-hidden className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3 pr-3">
                      {Array.from({ length: drawn }, (_, k) => <span key={k} className="of-bay" style={{ "--k": before + k } as CSSProperties}><Cabin seats={row.seats} taken={line[k] ?? 0} water={row.water} /></span>)}
                      {row.count > drawn ? <span className="text-[13px] font-semibold text-slate-600">+{row.count - drawn} more</span> : null}
                    </div>
                  ) : null}
                  {row.modes.length || row.owner ? (
                    <p className="m-0 mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] leading-snug text-slate-600">
                      {row.modes.map((mode) => <span key={mode.label}><b className="font-semibold text-slate-900">{mode.label}</b>{mode.hint ? ` ${mode.hint.charAt(0).toLowerCase()}${mode.hint.slice(1)}` : ""}</span>)}
                      {row.owner ? <span className="inline-flex items-center gap-1.5">{row.owner.strong ? <ShieldCheck className="h-3.5 w-3.5 text-[#02665e]" aria-hidden /> : null}{row.owner.label}</span> : null}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {kit.length || total ? (
        <div className={`px-4 pb-5 sm:px-6 ${rows.length ? "pt-4" : ""}`}>
          {total ? <p className="m-0 text-[12.5px] text-slate-600">The operator confirms the vehicle when you book.</p> : null}
          {kit.length ? (
            <>
              {rows.length ? <h3 className="m-0 mt-4 text-[15px] font-bold leading-tight text-slate-950">What they bring</h3> : null}
              <ul className="m-0 mt-3 grid list-none grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-4 gap-y-3 p-0 sm:grid-cols-[repeat(auto-fill,minmax(185px,1fr))]">
                {kit.map(({ name, Icon }, k) => <li key={name} style={{ "--k": Math.min(k, 12) } as CSSProperties} className="of-kit flex min-w-0 items-center gap-2.5 text-[14px] font-medium leading-snug text-slate-900"><Icon className="h-[18px] w-[18px] flex-none text-[#02665e]" aria-hidden /><span className="min-w-0 break-words">{name}</span></li>)}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Step({ label, off, onClick, Icon }: { label: string; off: boolean; onClick: () => void; Icon: LucideIcon }) {
  return <button type="button" aria-label={label} aria-disabled={off} onClick={() => { if (!off) onClick(); }} className={`grid h-11 w-11 flex-none place-items-center rounded-full border border-solid border-white/40 bg-transparent p-0 text-white transition-colors [font-family:inherit] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${off ? "cursor-not-allowed opacity-40" : "cursor-pointer hover:bg-white hover:text-[#053b35]"}`}><Icon className="h-[18px] w-[18px]" aria-hidden /></button>;
}

/** The cabin from above, front to the right. Taken seats hold a person. */
function Cabin({ seats, taken, water }: { seats: number; taken: number; water: boolean }) {
  const across = seats <= 6 ? 2 : seats <= 12 ? 3 : 4;
  const shown = Math.min(seats, 56);
  return (
    <span data-used={taken > 0} className={`of-cab relative inline-flex items-center gap-2 border-2 border-solid border-slate-300 bg-white py-2 pl-2.5 pr-4 ${water ? "rounded-l-[14px] rounded-r-[56px] pr-7" : "rounded-l-[11px] rounded-r-[22px]"}`}>
      <span className="grid grid-flow-col gap-1" style={{ gridTemplateRows: `repeat(${across}, 17px)` }}>
        {Array.from({ length: shown }, (_, k) => {
          // The front row fills first, so people sit next to the driver's end.
          const seat = shown - 1 - k;
          return <span key={k} className="relative h-[17px] w-[17px] rounded-[5px] bg-[#dbe7e2]">{seat < taken ? <span style={{ "--k": Math.min(seat, 12) } as CSSProperties} className="of-person absolute inset-0 grid place-items-center rounded-[5px] bg-[#02665e] text-white"><User className="h-3 w-3" strokeWidth={2.6} /></span> : null}</span>;
        })}
      </span>
      <span className="h-[17px] w-[17px] self-start rounded-[5px] border-2 border-solid border-slate-300" />
      {water ? null : <><span className="of-light absolute -right-[3px] top-2 h-2.5 w-1 rounded-full bg-amber-400" /><span className="of-light absolute -right-[3px] bottom-2 h-2.5 w-1 rounded-full bg-amber-400" /></>}
    </span>
  );
}
