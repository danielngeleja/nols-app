"use client";

import { useState } from "react";
import { BedDouble, Check, Minus, Pencil, Plus, Trash2, TriangleAlert, Wallet } from "lucide-react";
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

  const whole = rooms.some(room => room.bookingMode === "ENTIRE_UNIT");
  const one = whole ? "unit" : "room";
  const table = (
    <div className={`ap-rental-card ap-rent${layoutActions ? " has-actions" : ""}`}>
      <div className="ap-rent-row is-head" aria-hidden>
        <span>{whole ? "Layout" : "Room type"}</span><span>{whole ? "Units" : "Rooms"} let</span><span>Rent, one {one}</span><span>A month</span>{layoutActions && <span />}
      </div>
      <ul>
        {rows.map(row => {
          const { room, index } = row;
          const name = room.roomType;
          const photo = Array.isArray(room.roomImages)
            ? room.roomImages.find(src => typeof src === "string" && /^https?:\/\//i.test(src))
            : undefined;
          const bedrooms = bedroomsOf(room);
          const identity = <>
            <span className="ap-rent-thumb" aria-hidden>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {photo ? <img src={photo} alt="" loading="lazy" /> : <BedDouble />}
            </span>
            <span className="ap-rent-name">
              <strong>{name}</strong>
              <small>{[bedrooms ? `${bedrooms} ${bedrooms === 1 ? "bedroom" : "bedrooms"}` : null, room.maxGuestsPerUnit ? `Sleeps ${room.maxGuestsPerUnit}` : null, layoutActions?.editingIndex === index ? "Editing now" : null].filter(Boolean).join(" · ")}</small>
            </span>
          </>;
          return (
            <li key={`${keyOf(room)}:${index}`} className="ap-rent-row">
              {change || rooms.length === 1 ? <div className="ap-rent-id">{identity}</div>
                : <button type="button" className="ap-rent-id" aria-pressed={index === selected} aria-label={`Show lease terms for ${name}`} onClick={() => select(index)}>{identity}</button>}
              <div className="ap-rent-cell">
                <span className="ap-rent-label">{whole ? "Units" : "Rooms"} let</span>
                <div className="ap-income-occupancy" role="group" aria-label={`${row.occupied} of ${row.units} ${name} ${one}s let`}>
                  {change && <button type="button" aria-label={`One fewer ${name} let`} disabled={row.occupied === 0} onClick={() => setOccupied(row, row.occupied - 1)}><Minus aria-hidden /></button>}
                  <span><strong>{row.occupied}</strong> of {row.units}</span>
                  {change && <button type="button" aria-label={`One more ${name} let`} disabled={row.occupied === row.units} onClick={() => setOccupied(row, row.occupied + 1)}><Plus aria-hidden /></button>}
                </div>
              </div>
              <div className="ap-rent-cell">
                <span className="ap-rent-label">Rent, one {one}</span>
                {change ? (
                  <label className="ap-income-rent" data-missing={!row.rent || undefined}>
                    <span>TZS</span>
                    <input inputMode="numeric" aria-label={`${name} monthly rent for one ${one} in TZS`} placeholder="Set rent"
                      value={room.monthlyRent?.toLocaleString("en-US") ?? ""}
                      onFocus={() => select(index)} onChange={event => readWholeTzs(event, value => change(index, value))} />
                  </label>
                ) : <strong className="ap-rent-fixed">{row.rent ? `TZS ${tzs(row.rent)}` : "Not set"}</strong>}
                {row.warning && <p className="ap-income-warning"><TriangleAlert aria-hidden />{row.warning}</p>}
              </div>
              <div className="ap-rent-cell ap-rent-sum">
                <span className="ap-rent-label">A month</span>
                <strong data-missing={!row.rent || undefined}>{row.rent ? `TZS ${tzs(row.income)}` : "Rent needed"}</strong>
              </div>
              {layoutActions && <div className="ap-rent-actions">
                <button type="button" aria-label={`Edit ${name}`} title="Edit layout" onClick={() => layoutActions.edit(index)}><Pencil aria-hidden /></button>
                <button type="button" aria-label={`Remove ${name}`} title="Remove layout" onClick={() => layoutActions.remove(index)}><Trash2 aria-hidden /></button>
              </div>}
            </li>
          );
        })}
      </ul>
      <div className="ap-rent-total" aria-live="polite">
        <p>
          <strong>{occupied} of {units} {one}s let</strong>
          <small>{missing ? `${missing} ${missing === 1 ? "rent" : "rents"} still to set` : occupied < units ? `TZS ${tzs(full)} when all are let` : "Before discounts and fees"}</small>
        </p>
        {change && occupied < units && <button type="button" className="ap-btn" onClick={() => setEmpty({})}>Show all let</button>}
        <b>{missing === rows.length ? "Rent not set" : <>TZS {tzs(income)}<small>a month</small></>}</b>
      </div>
    </div>
  );
  if (!change) return table;
  return (
    <section className="ap-card">
      <header className="ap-card-head">
        <span className="ap-card-head-no"><Wallet className="h-3.5 w-3.5" aria-hidden /></span>
        <div className="ap-card-head-copy">
          <h3 className="ap-card-title">{layoutActions ? "Saved layouts and rent" : "Rent for each room type"}</h3>
          <p className="ap-card-sub">Set the rent for one {one} of each type.</p>
        </div>
        {missing
          ? <span className="ap-card-tag is-todo">{missing} {missing === 1 ? "rent" : "rents"} to set</span>
          : <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />{rows.length} {rows.length === 1 ? "rent" : "rents"} set</span>}
      </header>
      {table}
    </section>
  );
}
