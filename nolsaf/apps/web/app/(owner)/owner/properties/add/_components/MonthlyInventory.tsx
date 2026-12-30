"use client";

import { useState } from "react";
import { BedDouble, Eye, Minus, Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";
import payout from "@/components/owner-payouts/owner-payouts.module.css";
import { readWholeTzs } from "./LongStayTermsCard";

type MonthlyRoom = {
  code?: string;
  roomType: string;
  roomsCount: number;
  monthlyRent?: number;
  bookingMode?: "ROOM" | "ENTIRE_UNIT";
  bedrooms?: unknown[];
  roomImages?: string[];
  maxGuestsPerUnit?: number;
};

const MAX_RENT = 200_000_000;
const tzs = (value: number) => value.toLocaleString("en-US");
const keyOf = (room: MonthlyRoom) => room.code || room.roomType.trim().toLowerCase();
const bedroomsOf = (room: MonthlyRoom) => room.bookingMode === "ENTIRE_UNIT" ? room.bedrooms?.length ?? 0 : 0;

function rentWarning(room: MonthlyRoom, rooms: MonthlyRoom[]): string | null {
  const rent = room.monthlyRent || 0;
  if (!rent) return null;
  if (rent > MAX_RENT) return `Highest rent is ${tzs(MAX_RENT)}`;
  const smaller = rooms.find(other => bedroomsOf(other) > 0 && bedroomsOf(other) < bedroomsOf(room) && (other.monthlyRent || 0) > rent);
  return smaller ? `Less than your ${smaller.roomType}` : null;
}

export function MonthlyInventory({ rooms, selected, select, change, layoutActions }: {
  rooms: MonthlyRoom[];
  selected: number;
  select: (index: number) => void;
  change?: (index: number, rent: number | "") => void;
  layoutActions?: { edit: (index: number) => void; remove: (index: number) => void; editingIndex: number | null };
}) {
  const [empty, setEmpty] = useState<Record<string, number>>({});
  const rows = rooms.map((room, index) => {
    const units = Math.max(0, Number(room.roomsCount) || 0);
    const rent = room.monthlyRent || 0;
    const occupied = units - Math.min(units, empty[keyOf(room)] || 0);
    return { room, index, units, rent, occupied, income: rent * occupied, full: rent * units, warning: rentWarning(room, rooms) };
  });
  const units = rows.reduce((sum, row) => sum + row.units, 0);
  const occupied = rows.reduce((sum, row) => sum + row.occupied, 0);
  const income = rows.reduce((sum, row) => sum + row.income, 0);
  const full = rows.reduce((sum, row) => sum + row.full, 0);
  const missing = rows.filter(row => !row.rent).length;
  const setOccupied = (row: (typeof rows)[number], count: number) =>
    setEmpty(current => ({ ...current, [keyOf(row.room)]: row.units - Math.max(0, Math.min(row.units, count)) }));

  return (
    <section className={`${payout.card} ap-rental-card ap-income-card${layoutActions ? " ap-income-with-layouts" : ""}`}>
      <header className={payout.lead}>
        <div aria-live="polite">
          <h3 className="ap-money-title">{layoutActions ? "Saved layouts and rent" : "Estimated monthly income"}</h3>
          <p className={`${payout.big} ap-income-total`}>
            {missing === rows.length ? "Rent not set" : <>TZS {tzs(income)} <span>{missing ? "from rents set so far" : "estimated per month"}</span></>}
          </p>
          <p className={payout.soft}>
            {missing ? `${missing} ${missing === 1 ? "rent" : "rents"} to set · ` : ""}
            {occupied} of {units} units let{occupied < units && full > 0 ? ` · TZS ${tzs(full)} at full occupancy` : ""}
          </p>
        </div>
        {change && occupied < units && (
          <button type="button" onClick={() => setEmpty({})} className={payout.ghost}>Reset occupancy</button>
        )}
      </header>

      <div className={`${payout.part} ap-income-details`}>
        <ul className="ap-income-list">
          {rows.map(row => {
            const { room, index } = row;
            const name = room.roomType;
            const active = index === selected;
            const photo = layoutActions && Array.isArray(room.roomImages)
              ? room.roomImages.find(src => typeof src === "string" && /^https?:\/\//i.test(src))
              : undefined;
            const bedrooms = bedroomsOf(room);
            return (
              <li key={`${keyOf(room)}:${index}`} className="ap-income-row" data-active={active || undefined}>
                <div className="ap-income-identity">
                  <button type="button" className="ap-income-unit" aria-pressed={active} aria-controls={change ? "listing-lease-terms" : undefined}
                    aria-label={`Show lease terms for ${name}`} onClick={() => select(index)}>
                    {layoutActions && <span className="ap-income-thumb" aria-hidden>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {photo ? <img src={photo} alt="" loading="lazy" /> : <BedDouble />}
                    </span>}
                    <span className="ap-income-unit-copy">
                      <strong>{name}</strong>
                      {layoutActions && <span>{row.units} {row.units === 1 ? "unit" : "units"} · {bedrooms} {bedrooms === 1 ? "bedroom" : "bedrooms"}{room.maxGuestsPerUnit ? ` · Sleeps ${room.maxGuestsPerUnit}` : ""}</span>}
                      <span><Eye aria-hidden />{active ? "Terms selected" : "Show terms"}</span>
                    </span>
                  </button>
                  {layoutActions && <div className="ap-income-layout-actions">
                    {layoutActions.editingIndex === index && <small>Editing</small>}
                    <button type="button" aria-label={`Edit ${name}`} title="Edit layout" onClick={() => layoutActions.edit(index)}><Pencil aria-hidden /></button>
                    <button type="button" aria-label={`Remove ${name}`} title="Remove layout" onClick={() => layoutActions.remove(index)}><Trash2 aria-hidden /></button>
                  </div>}
                </div>
                <div className="ap-income-calculation">
                <div className="ap-income-field">
                  <span className="ap-income-label">Units let</span>
                  <div className="ap-income-occupancy" role="group" aria-label={`${row.occupied} of ${row.units} ${name} units let`}>
                    {change && <button type="button" aria-label={`One fewer ${name} let`} disabled={row.occupied === 0} onClick={() => setOccupied(row, row.occupied - 1)}><Minus aria-hidden /></button>}
                    <span><strong>{row.occupied}</strong> / {row.units}</span>
                    {change && <button type="button" aria-label={`One more ${name} let`} disabled={row.occupied === row.units} onClick={() => setOccupied(row, row.occupied + 1)}><Plus aria-hidden /></button>}
                  </div>
                </div>
                <div className="ap-income-field ap-income-rate">
                  <span className="ap-income-operator" aria-hidden>×</span>
                  <span className="ap-income-label">Rent per unit</span>
                  {change ? (
                    <label className="ap-income-rent" data-missing={!row.rent || undefined}>
                      <span>TZS</span>
                      <input inputMode="numeric" aria-label={`${name} monthly rent for one unit in TZS`} placeholder="Set rent"
                        value={room.monthlyRent?.toLocaleString("en-US") ?? ""}
                        onFocus={() => select(index)} onChange={event => readWholeTzs(event, value => change(index, value))} />
                    </label>
                  ) : <strong>{row.rent ? `TZS ${tzs(row.rent)}` : "Rent not set"}</strong>}
                  {row.warning && <p className="ap-income-warning"><TriangleAlert aria-hidden />{row.warning}</p>}
                </div>
                <div className="ap-income-field ap-income-amount">
                  <span className="ap-income-operator" aria-hidden>=</span>
                  <span className="ap-income-label">Monthly estimate</span>
                  <strong>{row.rent ? `TZS ${tzs(row.income)}` : "Rent not set"}</strong>
                </div>
                </div>
              </li>
            );
          })}
        </ul>
        <p className={payout.soft}>{change ? "Units let is for this estimate. Income is before discounts and fees." : "Income is before discounts and fees."}</p>
      </div>
    </section>
  );
}
