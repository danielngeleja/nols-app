"use client";

/** Which floor each home is on: the building, top floor first. One home is one tap; several are counted up floor by floor. */
import { Building2, Check, DoorClosed, Minus, Plus } from "lucide-react";
import { floorsAnswered, floorTitle, floorWords } from "@/lib/unitFloors";
import css from "./unit-floors.module.css";

export function UnitFloors({ units, count, total, name, floors, spread, onChange }: {
  /** Several homes of one layout, not one entire place. */
  units: boolean; count: number; total: number; name: string;
  floors: number[]; spread: Record<number, number>;
  onChange: (floors: number[], spread: Record<number, number>) => void;
}) {
  const many = units && count > 1, whole = !units && floors.length === total;
  const placed = floors.filter((floor) => floor < total).reduce((sum, floor) => sum + (Number(spread[floor]) || 0), 0), left = Math.max(0, count - placed);
  const done = floorsAnswered({ units, count, total, floors, spread });
  const put = (floor: number, n: number) => {
    const next = { ...spread, [floor]: n };
    const used = Object.keys(next).map(Number).filter((f) => next[f] > 0 && f < total).sort((a, b) => a - b);
    onChange(used, Object.fromEntries(used.map((f) => [f, next[f]])));
  };
  const only = (floor: number) => onChange([floor], { [floor]: 1 });
  const rows = Array.from({ length: total }, (_, i) => total - 1 - i);

  return (
    <section className="ap-card" id="unit-floors">
      <header className="ap-card-head">
        <span className="ap-card-head-no" aria-hidden><Building2 className="h-4 w-4" /></span>
        <div className="ap-card-head-copy">
          <h3 className="ap-card-title">{many ? "Which floors are they on?" : "Which floor is it on?"}</h3>
          <p className="ap-card-sub">{many ? `Place all ${count} on their real floors.` : units ? "Tap its floor." : "Tap its floor, or the roof if it uses the whole building."}</p>
        </div>
        {done ? <span className="ap-card-tag"><Check className="h-3.5 w-3.5" aria-hidden />{whole ? "Whole building" : floorWords(floors)}</span>
          : <span className="ap-card-tag is-todo" role="status">{many ? placed > count ? `${placed - count} too many` : `${placed} of ${count} placed` : "Required"}</span>}
      </header>
      <div className={`ap-card-body ${css.street}`}>
        <div className={css.building} role={many ? "group" : "radiogroup"} aria-label={`Floor of ${name}`}>
          {units ? <span className={css.roof} aria-hidden /> : (
            <button type="button" role="radio" aria-checked={whole} className={css.roof} data-pick onClick={() => onChange([...rows].reverse(), {})}>{whole ? <Check aria-hidden /> : null}The whole building</button>
          )}
          <div className={css.floors}>
            {rows.map((floor) => {
              const here = Number(spread[floor]) || 0, on = whole || here > 0, title = floorTitle(floor);
              const inside = <><b>{floor === 0 ? "G" : floor}</b><span>{title}</span></>;
              return many ? (
                <div key={floor} className={css.floor} data-on={on || undefined}>
                  {inside}
                  <i aria-hidden>{Array.from({ length: Math.min(here, 5) }, (_, i) => <DoorClosed key={i} />)}{here > 5 ? <small>+{here - 5}</small> : null}</i>
                  <span className="ap-stepper is-small">
                    <button type="button" className="ap-step-btn" aria-label={`One fewer on the ${title}`} disabled={!here} onClick={() => put(floor, here - 1)}><Minus className="h-3.5 w-3.5" /></button>
                    <output className={css.count} aria-label={`On the ${title}`}>{here}</output>
                    <button type="button" className="ap-step-btn is-plus" aria-label={`One more on the ${title}`} disabled={!left} onClick={() => put(floor, here + 1)}><Plus className="h-3.5 w-3.5" /></button>
                  </span>
                </div>
              ) : (
                <button key={floor} type="button" role="radio" aria-checked={on && !whole} className={css.floor} data-on={on || undefined} onClick={() => only(floor)}>
                  {inside}<i aria-hidden>{on ? <DoorClosed /> : <><s /><s /><s /></>}</i>{on && !whole ? <Check className={css.tick} aria-hidden /> : null}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
