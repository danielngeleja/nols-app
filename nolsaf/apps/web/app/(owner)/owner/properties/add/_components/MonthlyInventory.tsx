"use client";

import { useState } from "react";
import { DoorClosed, DoorOpen, Eye, Minus, Plus, TriangleAlert } from "lucide-react";
import { readWholeTzs } from "./LongStayTermsCard";

type MonthlyRoom = {
  code?: string;
  roomType: string;
  roomsCount: number;
  monthlyRent?: number;
  bookingMode?: "ROOM" | "ENTIRE_UNIT";
  bedrooms?: unknown[];
};

/** The highest rent the wizard accepts for one unit. */
const MAX_RENT = 200_000_000;
/** More units than this read better as a counter than as a row of doors. */
const MAX_DOORS = 12;

/** Each unit type keeps one colour, on its doors and in the income bar. */
const TONES = [
  { fill: "bg-teal-300", door: "bg-teal-300 text-teal-950" },
  { fill: "bg-sky-300", door: "bg-sky-300 text-sky-950" },
  { fill: "bg-amber-200", door: "bg-amber-200 text-amber-950" },
  { fill: "bg-violet-300", door: "bg-violet-300 text-violet-950" },
];

const tzs = (value: number) => value.toLocaleString("en-US");
const keyOf = (room: MonthlyRoom) => room.code || room.roomType.trim().toLowerCase();
const bedroomsOf = (room: MonthlyRoom) => (room.bookingMode === "ENTIRE_UNIT" ? room.bedrooms?.length ?? 0 : 0);

/** A rent that is probably a typing slip: too high to save, or a bigger home for less than a smaller one. */
function rentWarning(room: MonthlyRoom, rooms: MonthlyRoom[]): string | null {
  const rent = room.monthlyRent || 0;
  if (!rent) return null;
  if (rent > MAX_RENT) return `Highest rent is ${tzs(MAX_RENT)}`;
  const smaller = rooms.find((other) => bedroomsOf(other) > 0 && bedroomsOf(other) < bedroomsOf(room) && (other.monthlyRent || 0) > rent);
  return smaller ? `Less than your ${smaller.roomType}` : null;
}

export function MonthlyInventory({ rooms, selected, select, change }: {
  rooms: MonthlyRoom[];
  selected: number;
  select: (index: number) => void;
  change?: (index: number, rent: number | "") => void;
}) {
  // A what-if only: empty units per type. Never saved, and it changes no lease.
  const [empty, setEmpty] = useState<Record<string, number>>({});

  const rows = rooms.map((room, index) => {
    const units = Math.max(0, Number(room.roomsCount) || 0);
    const rent = room.monthlyRent || 0;
    const let_ = units - Math.min(units, empty[keyOf(room)] || 0);
    return { room, index, units, rent, let: let_, income: rent * let_, full: rent * units, tone: TONES[index % TONES.length], warning: rentWarning(room, rooms) };
  });
  const units = rows.reduce((sum, row) => sum + row.units, 0);
  const letUnits = rows.reduce((sum, row) => sum + row.let, 0);
  const income = rows.reduce((sum, row) => sum + row.income, 0);
  const full = rows.reduce((sum, row) => sum + row.full, 0);
  const missing = rows.filter((row) => !row.rent).length;
  const setLet = (row: (typeof rows)[number], count: number) =>
    setEmpty((current) => ({ ...current, [keyOf(row.room)]: row.units - Math.max(0, Math.min(row.units, count)) }));

  return (
    <section className="ap-card">
      <header className="ap-card-head">
        <div className="ap-card-head-copy">
          <h3 className="ap-card-title">Monthly income</h3>
          <p className="ap-card-sub">{change ? "Tap a door to see an empty unit" : "Every unit let"}</p>
        </div>
        {letUnits < units ? (
          <button type="button" onClick={() => setEmpty({})} className="cursor-pointer rounded-md border-0 bg-white/10 px-2.5 py-1 text-[12px] font-semibold text-white hover:bg-white/20 [font-family:inherit]">Fill all</button>
        ) : null}
        <span className={`ap-card-tag${missing ? " is-todo" : ""}`}>{missing ? `${missing} ${missing === 1 ? "rent" : "rents"} to set` : `${units} ${units === 1 ? "unit" : "units"}`}</span>
      </header>

      <div className="ap-card-body">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1" aria-live="polite">
          <p className="m-0 text-[28px] font-bold leading-none tabular-nums text-white">
            <span className="mr-1.5 text-[14px] font-semibold text-white/60">TZS</span>{tzs(income)}
            <span className="ml-1.5 text-[14px] font-semibold text-white/60">{missing ? "a month so far" : "a month"}</span>
          </p>
          <p className="m-0 text-[13px] tabular-nums text-white/70">
            {income < full
              ? <><strong className="font-semibold text-amber-200">{tzs(full - income)} less</strong> with {units - letUnits} empty</>
              : full > 0 && !missing ? <>{tzs(full * 12)} a year when full</> : null}
          </p>
        </div>

        {/* One bar for the whole property: each type's share, dimmed where it stands empty. */}
        <div className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-white/10" aria-hidden>
          {rows.filter((row) => row.full > 0).map((row) => (
            <span key={row.index} className="relative block h-full bg-white/10 transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(row.full / full) * 100}%` }}>
              <span className={`block h-full transition-[width] duration-300 motion-reduce:transition-none ${row.tone.fill}`} style={{ width: `${(row.income / row.full) * 100}%` }} />
            </span>
          ))}
        </div>

        <ul className="m-0 mt-4 list-none space-y-2 p-0">
          {rows.map((row) => {
            const active = row.index === selected;
            const name = row.room.roomType;
            return (
              <li key={row.index} className={`box-border grid items-center gap-x-5 gap-y-3 rounded-lg grid-cols-[minmax(0,1fr)_10rem] border border-solid p-3 lg:grid-cols-[minmax(0,1fr)_auto_11rem_8rem] ${active ? "border-teal-300/60 bg-teal-300/10" : "border-white/10 bg-white/[0.03]"}`}>
                <button type="button" aria-pressed={active} aria-label={`Preview the lease for ${name}`} onClick={() => select(row.index)}
                  className="group order-1 flex min-w-0 cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-left text-white [font-family:inherit]">
                  <span className={`h-3 w-3 shrink-0 rounded-sm ${row.tone.fill}`} aria-hidden />
                  <span className="min-w-0">
                    <span className="block break-words text-[14.5px] font-semibold">{name}</span>
                    <span className={`mt-0.5 flex items-center gap-1 text-[12px] ${active ? "text-teal-200" : "text-white/55 group-hover:text-white"}`}>
                      <Eye className="h-3.5 w-3.5" aria-hidden />{active ? "Lease shown" : "Show lease"}
                    </span>
                  </span>
                </button>

                <Doors row={row} onSet={change ? (count) => setLet(row, count) : undefined} />

                <div className="order-4 min-w-0 lg:order-3">
                  {change ? (
                    <label className={`box-border flex h-11 items-center gap-2 rounded-md border border-solid bg-black/20 px-3 focus-within:border-teal-300 ${row.rent && !row.warning ? "border-white/20" : "border-amber-300/70"}`}>
                      <span className="text-[12px] font-semibold text-white/50">TZS</span>
                      <input inputMode="numeric" aria-label={`${name} monthly rent for one unit in TZS`} placeholder="Set rent" value={row.room.monthlyRent?.toLocaleString("en-US") ?? ""}
                        onFocus={() => select(row.index)} onChange={(event) => readWholeTzs(event, (value) => change(row.index, value))}
                        className="w-full min-w-0 border-0 bg-transparent p-0 text-right text-[15px] font-semibold tabular-nums text-white outline-none placeholder:text-white/40 [font-family:inherit]" />
                    </label>
                  ) : (
                    <p className="m-0 text-[15px] font-semibold tabular-nums text-right text-white">{row.rent ? <>{tzs(row.rent)} <span className="text-[12px] font-normal text-white/55">each</span></> : "No rent yet"}</p>
                  )}
                  {row.warning ? <p className="m-0 mt-1 flex items-center gap-1 text-[12px] text-amber-200"><TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />{row.warning}</p> : null}
                </div>

                <p className="m-0 text-[15px] font-semibold tabular-nums order-2 text-right text-white lg:order-4">
                  {row.rent ? tzs(row.income) : <span className="text-white/40">0</span>}
                  {row.full > 0 && rows.length > 1 ? <span className="block text-[12px] font-normal text-white/55">{Math.round((row.full / full) * 100)}% of full rent</span> : null}
                </p>
              </li>
            );
          })}
        </ul>

        <p className="m-0 mt-3 text-[12px] text-white/55">Before discounts and fees.{change ? " Doors are an estimate and are not saved." : ""}</p>
      </div>
    </section>
  );
}

/** One door per unit, lit while let. A large type gets a counter instead. */
function Doors({ row, onSet }: {
  row: { room: MonthlyRoom; units: number; let: number; tone: { door: string } };
  onSet?: (count: number) => void;
}) {
  const label = `${row.let} of ${row.units} ${row.room.roomType} let`;
  if (row.units > MAX_DOORS) {
    const step = "grid h-9 w-9 cursor-pointer place-items-center rounded-md border-0 bg-white/10 p-0 text-white hover:bg-white/20 disabled:cursor-default disabled:opacity-40";
    return (
      <div className="order-3 flex items-center gap-2 lg:order-2" role="group" aria-label={label}>
        {onSet ? <button type="button" aria-label="One more empty" disabled={row.let === 0} onClick={() => onSet(row.let - 1)} className={step}><Minus className="h-4 w-4" aria-hidden /></button> : null}
        <span className="min-w-[4.5rem] text-center text-[14px] font-semibold tabular-nums text-white">{row.let}<span className="font-normal text-white/55"> / {row.units} let</span></span>
        {onSet ? <button type="button" aria-label="One more let" disabled={row.let === row.units} onClick={() => onSet(row.let + 1)} className={step}><Plus className="h-4 w-4" aria-hidden /></button> : null}
      </div>
    );
  }
  return (
    <div className="order-3 flex flex-wrap gap-1.5 lg:order-2 lg:max-w-[15.5rem]" role="group" aria-label={label}>
      {Array.from({ length: row.units }, (_, i) => {
        const isLet = i < row.let;
        const Icon = isLet ? DoorClosed : DoorOpen;
        const look = `box-border grid h-9 w-9 place-items-center rounded-md border p-0 ${isLet ? `border-solid border-transparent ${row.tone.door}` : "border-dashed border-white/35 bg-transparent text-white/60"}`;
        return onSet ? (
          <button key={i} type="button" aria-pressed={isLet} aria-label={`Unit ${i + 1}, ${isLet ? "let" : "empty"}`} onClick={() => onSet(isLet ? i : i + 1)}
            className={`${look} cursor-pointer transition-colors hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300`}>
            <Icon className="h-4 w-4" aria-hidden />
          </button>
        ) : <span key={i} className={look} aria-hidden><Icon className="h-4 w-4" /></span>;
      })}
    </div>
  );
}
