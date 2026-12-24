"use client";

import { ROAD_WITHIN_M, type Road } from "./model";
import css from "./events-admin.module.css";

type Props = { close: boolean; onClose: (close: boolean) => void; road: Road | undefined; stays: { count: number; counting: boolean; radiusKm: number } | null };

/** The two ways to look at a pin, joined by the zoom between them. Each says what it would show. */
export default function Sight({ close, onClose, road, stays }: Props) {
  const spot = road === undefined ? "Checking the road" : !road ? "Road not found" : road.metres < 5 ? "On the road" : `${road.metres} m from a road`;
  const around = !stays ? "Not open here yet" : stays.counting ? "Counting" : `${stays.count} within ${stays.radiusKm} km`;
  return (
    <div className={css.sight} role="group" aria-label="Map view" data-close={close || undefined}>
      <button type="button" aria-pressed={close} aria-label={`Exact spot, ${spot}`} onClick={() => onClose(true)} data-far={(road && road.metres > ROAD_WITHIN_M) || undefined}>
        <svg viewBox="0 0 36 36" aria-hidden><circle cx="18" cy="18" r="16.5" /><g><path d="M18 6.5v5.5M18 24v5.5M6.5 18H12M24 18h5.5" /></g><circle cx="18" cy="18" r="3" /></svg>
        <span><b>Exact spot</b><small>{spot}</small></span>
      </button>
      <i aria-hidden><u /></i>
      <button type="button" aria-pressed={!close} aria-label={`Stays around, ${around}`} onClick={() => onClose(false)} data-far={(stays && !stays.counting && !stays.count) || undefined}>
        <svg viewBox="0 0 36 36" aria-hidden><circle cx="18" cy="18" r="16.5" /><g><circle cx="18" cy="8.5" r="2.4" /><circle cx="26.5" cy="22.5" r="2.4" /><circle cx="9.8" cy="22.5" r="2.4" /></g><circle cx="18" cy="18" r="3" /></svg>
        <span><b>Stays around</b><small>{around}</small></span>
      </button>
    </div>
  );
}
