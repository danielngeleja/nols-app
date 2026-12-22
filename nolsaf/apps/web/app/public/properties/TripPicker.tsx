"use client";

/**
 * When and Who, as parts of the one search bar. "When" opens a strip of the
 * coming days joined to the bar: one band stretches from the day of arrival to
 * the day of leaving. It floats, so the list below stays where it is. People are
 * counted in place, and the list follows once the counting stops.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CalendarDays, ChevronLeft, ChevronRight, Minus, Plus, Users, X } from "lucide-react";
import DatePicker from "@/components/ui/DatePicker";
import { comingDays, dayAfter, MAX_TRIP_GUESTS, todayInTanzania, tripDates, tripNights, weekendFrom, type StayTrip } from "@/lib/stayTrip";

const DAY = 48, DAYS = 120;
const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#02665e]";
const STEP = `flex h-8 w-8 lg:h-7 lg:w-7 flex-none cursor-pointer items-center justify-center rounded-md border-0 bg-[#eaf3f1] p-0 text-[#02665e] [font-family:inherit] transition-colors hover:bg-[#d6e8e4] ${FOCUS} disabled:cursor-default disabled:bg-slate-50 disabled:text-slate-300`;
const SMALL = `flex h-8 flex-none cursor-pointer items-center justify-center rounded-md border-0 bg-[#eaf3f1] text-[13px] font-semibold text-[#02665e] [font-family:inherit] transition-colors hover:bg-[#d6e8e4] ${FOCUS}`;
const LABEL = "hidden text-[12px] font-bold leading-4 text-[#02665e] lg:block";
const say = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(new Date(`${day}T00:00:00Z`));

export default function TripPicker({ trip, showDates, onChange }: {
  trip: StayTrip;
  /** Homes by the month are asked for, not booked by date. */
  showDates: boolean;
  onChange: (trip: StayTrip) => void;
}) {
  const still = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [calendar, setCalendar] = useState(false);
  const [guests, setGuests] = useState(trip.guests);
  const opener = useRef<HTMLButtonElement | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ trip, onChange });
  useEffect(() => { latest.current = { trip, onChange }; });
  useEffect(() => setGuests(trip.guests), [trip.guests]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); if (closing.current) clearTimeout(closing.current); }, []);

  const count = (next: number) => {
    setGuests(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      latest.current.onChange({ ...latest.current.trip, guests: next });
    }, 450);
  };
  const setDates = (checkIn: string, checkOut: string) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    onChange({ checkIn, checkOut, guests });
  };
  const choose = (checkIn: string, checkOut: string) => {
    setDates(checkIn, checkOut);
    // Left open a moment, so the band is seen reaching the last day.
    if (closing.current) clearTimeout(closing.current);
    closing.current = setTimeout(() => setOpen(false), still ? 0 : 650);
  };

  useEffect(() => {
    if (!open || calendar) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); opener.current?.focus(); } };
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !panel.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDown); };
  }, [open, calendar]);

  const nights = trip.checkIn ? tripNights(trip.checkIn, trip.checkOut) : 0;
  const nightText = `${nights} ${nights === 1 ? "night" : "nights"}`;
  const when = nights ? tripDates(trip.checkIn, trip.checkOut) : "Any dates";
  const swap = { initial: still ? false as const : { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.18 } };

  return (
    <>
      <div ref={root} className="order-3 flex h-11 basis-full items-stretch border-0 border-t border-solid border-slate-200/80 [&_*]:box-border lg:h-[50px] lg:basis-auto lg:border-l lg:border-t-0">
        {showDates ? (
          <div className={`relative flex min-w-0 flex-1 items-center transition-colors lg:w-[230px] lg:flex-none ${open ? "bg-[#eaf3f1]" : "hover:bg-slate-50"}`}>
            <button
              ref={opener}
              type="button"
              aria-expanded={open}
              aria-label={nights ? `Dates: ${when}, ${nightText}. Change` : "Choose dates"}
              onClick={() => setOpen((now) => !now)}
              className={`flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 border-0 bg-transparent pl-4 pr-2 text-left [font-family:inherit] ${FOCUS}`}
            >
              <CalendarDays className={`h-[18px] w-[18px] flex-none transition-colors ${nights || open ? "text-[#02665e]" : "text-slate-400"}`} aria-hidden />
              <span className="min-w-0 overflow-hidden">
                <span className={LABEL}>When</span>
                <motion.span key={when} {...swap} className={`block truncate text-[14px] leading-5 ${nights ? "font-semibold text-slate-900" : "text-slate-500"}`}>
                  {when}
                  {nights ? <span className="hidden font-medium text-slate-500 sm:inline">{`, ${nightText}`}</span> : null}
                </motion.span>
              </span>
            </button>
            {nights ? (
              <button type="button" aria-label="Clear dates" onClick={() => setDates("", "")} className={`mr-1.5 flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-700 ${FOCUS}`}>
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : null}
          </div>
        ) : null}

        <div role="group" aria-label="Guests" className={`flex items-center gap-3 pl-3.5 pr-2 lg:gap-5 lg:pl-4 lg:pr-3 ${showDates ? "flex-none border-0 border-l border-solid border-slate-200/80" : "flex-1 justify-between"}`}>
          <span className="flex items-center gap-2.5">
            <Users className={`h-[18px] w-[18px] flex-none transition-colors ${guests ? "text-[#02665e]" : "text-slate-400"}`} aria-hidden />
            <span className={showDates ? "hidden lg:block" : "block"}>
              <span className={LABEL}>Who</span>
              <span className={`block text-[14px] leading-5 lg:w-[68px] ${guests ? "font-semibold text-slate-900" : "text-slate-500"}`}>{guests ? `${guests} ${guests === 1 ? "guest" : "guests"}` : "Guests"}</span>
            </span>
          </span>
          <span className="flex items-center gap-1">
            <button type="button" aria-label="Fewer guests" disabled={!guests} onClick={() => count(guests - 1)} className={STEP}><Minus className="h-3.5 w-3.5" aria-hidden /></button>
            <span aria-live="polite" className={`w-8 overflow-hidden text-center text-[14px] font-semibold tabular-nums text-slate-900 lg:hidden ${showDates ? "" : "hidden"}`}>
              <motion.span key={guests} {...swap} className={`block ${guests ? "" : "font-normal text-slate-500"}`}>{guests || "Any"}</motion.span>
            </span>
            <button type="button" aria-label="More guests" disabled={guests >= MAX_TRIP_GUESTS} onClick={() => count(guests + 1)} className={STEP}><Plus className="h-3.5 w-3.5" aria-hidden /></button>
          </span>
        </div>
      </div>

      <AnimatePresence>
        {open && showDates ? (
          <motion.div
            ref={panel}
            key="days"
            data-days=""
            role="group"
            aria-label="Choose dates"
            initial={still ? false : { opacity: 0, clipPath: "inset(0 0 100% 0)" }}
            animate={{ opacity: 1, clipPath: "inset(0 -40px -60px -40px)" }}
            exit={still ? { opacity: 0 } : { opacity: 0, clipPath: "inset(0 0 100% 0)" }}
            transition={{ duration: still ? 0 : 0.28, ease: [0.22, 0.8, 0.24, 1] }}
            className="absolute inset-x-0 top-full z-30 rounded-b-lg border-0 border-t border-solid border-slate-200/80 bg-white shadow-[0_28px_40px_-18px_rgba(1,30,27,0.55)] [&_*]:box-border"
          >
            <DayStrip trip={trip} still={!!still} onChoose={choose} onCalendar={() => setCalendar(true)} />
          </motion.div>
        ) : null}
      </AnimatePresence>

      {calendar ? (
        <CalendarPopup
          trip={trip}
          onClose={() => { setCalendar(false); opener.current?.focus(); }}
          onChoose={(from, to) => { setDates(from, to); setCalendar(false); setOpen(false); opener.current?.focus(); }}
        />
      ) : null}
    </>
  );
}

/** The coming days side by side, with one band over the stay. */
function DayStrip({ trip, still, onChoose, onCalendar }: {
  trip: StayTrip;
  still: boolean;
  onChoose: (checkIn: string, checkOut: string) => void;
  onCalendar: () => void;
}) {
  const days = useMemo(() => comingDays(DAYS), []);
  const strip = useRef<HTMLDivElement | null>(null);
  const [start, setStart] = useState("");
  const [over, setOver] = useState("");
  const [at, setAt] = useState(() => Math.max(0, days.indexOf(trip.checkIn)));

  const from = days.indexOf(start || trip.checkIn);
  const last = start ? (over > start ? over : start) : trip.checkOut;
  const to = from < 0 ? -1 : days.indexOf(last) < 0 ? DAYS - 1 : days.indexOf(last);
  const weekends = [weekendFrom(days[0]), weekendFrom(days[7])];

  const show = (index: number, smooth: boolean) => strip.current?.scrollTo({ left: Math.max(0, index * DAY - DAY), behavior: smooth && !still ? "smooth" : "auto" });
  // Once, when the strip opens: start at the days already chosen.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => show(at, false), []);

  const pick = (day: string) => {
    if (!start || day < start) { setStart(day); setOver(""); return; }
    // The same day twice is one night.
    onChoose(start, day > start ? day : dayAfter(day));
    setStart("");
    setOver("");
  };
  const move = (event: ReactKeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = Math.min(DAYS - 1, Math.max(0, at + step));
    setAt(next);
    setOver(days[next]);
    strip.current?.querySelectorAll<HTMLButtonElement>("[data-day]")[next]?.focus();
  };
  const slide = (turn: 1 | -1) => strip.current?.scrollBy({ left: turn * Math.max(DAY * 4, Math.floor((strip.current.clientWidth * 0.7) / DAY) * DAY), behavior: still ? "auto" : "smooth" });

  return (
    <div className="pb-3 pt-3">
      <div className="flex items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-4">
          <motion.p key={start ? "leave" : "arrive"} initial={still ? false : { opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }} aria-live="polite" className="m-0 whitespace-nowrap text-[15px] font-bold text-slate-900">
            {start ? "When do you leave?" : "When do you arrive?"}
          </motion.p>
          <span className="hidden gap-1.5 sm:flex">
            {weekends.map(([a, b], index) => <button key={a} type="button" onClick={() => { setStart(""); show(days.indexOf(a), true); onChoose(a, b); }} className={`${SMALL} px-3`}>{index ? "Next weekend" : "This weekend"}</button>)}
          </span>
        </div>
        <span className="flex flex-none gap-1.5">
          <button type="button" aria-label="Earlier days" onClick={() => slide(-1)} className={`${SMALL} !hidden w-8 p-0 sm:!flex`}><ChevronLeft className="h-4 w-4" aria-hidden /></button>
          <button type="button" aria-label="Later days" onClick={() => slide(1)} className={`${SMALL} !hidden w-8 p-0 sm:!flex`}><ChevronRight className="h-4 w-4" aria-hidden /></button>
          <button type="button" onClick={onCalendar} className={`${SMALL} gap-1.5 px-3`}><CalendarDays className="h-4 w-4" aria-hidden />Full calendar</button>
        </span>
      </div>

      <div ref={strip} onKeyDown={move} onMouseLeave={() => setOver("")} className="relative mt-2 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="relative flex pt-6" style={{ width: DAYS * DAY }}>
          {from >= 0 ? (
            <motion.span
              aria-hidden
              initial={false}
              animate={{ left: from * DAY + 2, width: (to - from + 1) * DAY - 4 }}
              transition={still ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 38 }}
              className="absolute bottom-0 h-[52px] rounded-lg bg-[#02665e]"
            />
          ) : null}
          {days.map((day, index) => {
            const on = from >= 0 && index >= from && index <= to;
            const weekend = [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
            return (
              <div key={day} className="relative flex-none" style={{ width: DAY }}>
                {!index || day.endsWith("-01") ? <span className="absolute -top-6 left-1.5 whitespace-nowrap text-[13px] font-bold text-[#02665e]">{say(day, { month: "long", ...(day.slice(0, 4) === days[0].slice(0, 4) ? {} : { year: "numeric" }) })}</span> : null}
                <button
                  type="button"
                  data-day={day}
                  tabIndex={index === at ? 0 : -1}
                  aria-pressed={on}
                  aria-label={say(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                  onMouseEnter={() => setOver(day)}
                  onClick={() => { setAt(index); pick(day); }}
                  className={`flex h-[52px] w-full cursor-pointer flex-col items-center justify-center rounded-lg border-0 bg-transparent p-0 [font-family:inherit] transition-colors duration-150 ${FOCUS} ${on ? "text-white" : "text-slate-900 hover:bg-[#eaf3f1]"}`}
                >
                  <span className={`text-[11.5px] leading-4 ${on ? "text-white/80" : weekend ? "font-semibold text-[#02665e]" : "text-slate-500"}`}>{index ? say(day, { weekday: "short" }) : "Today"}</span>
                  <span className="text-[17px] font-bold leading-5 tabular-nums">{Number(day.slice(8))}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** The house calendar, for dates further ahead than the strip. */
function CalendarPopup({ trip, onClose, onChoose }: { trip: StayTrip; onClose: () => void; onChoose: (from: string, to: string) => void }) {
  const still = useReducedMotion();
  const [start, setStart] = useState("");
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-dates-title"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#02211e]/55 p-3 [&_*]:box-border"
    >
      <motion.div initial={still ? false : { y: 14, scale: 0.98 }} animate={{ y: 0, scale: 1 }} transition={{ duration: 0.22, ease: [0.22, 0.8, 0.24, 1] }} className="w-[min(21rem,100%)] rounded-xl bg-white p-3 shadow-2xl">
        <div className="flex items-center justify-between gap-3 px-1 pb-2">
          <h2 id="trip-dates-title" aria-live="polite" className="m-0 text-[16px] font-bold leading-6 text-slate-900">{start ? "When do you leave?" : "When do you arrive?"}</h2>
          <button type="button" autoFocus aria-label="Close" onClick={onClose} className={`${SMALL} w-8 p-0`}><X className="h-4 w-4" aria-hidden /></button>
        </div>
        <div className="[&>div]:!max-w-none [&>div]:!border-0 [&>div]:!p-1 [&>div]:!shadow-none">
          <DatePicker
            resetRangeAnchor
            minDate={todayInTanzania()}
            selected={start || (trip.checkIn ? [trip.checkIn, trip.checkOut] : undefined)}
            onSelectAction={(value) => {
              if (!Array.isArray(value)) return setStart(value);
              const from = value[0], to = value[value.length - 1];
              onChoose(from, to > from ? to : dayAfter(from));
            }}
          />
        </div>
      </motion.div>
    </motion.div>, document.body);
}
