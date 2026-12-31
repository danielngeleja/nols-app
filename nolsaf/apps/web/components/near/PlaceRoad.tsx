"use client";

/** The end of the line of stays, for visitors who know the place they come for, not our regions. The place asked about last is one touch away. */
import { Map as MapIcon } from "lucide-react";
import { sizeWords, type NearAsk } from "@/lib/nearPlace";
import css from "./place-road.module.css";

export default function PlaceRoad({ last: asked, brief, busy, onOpen, onLast }: { last: NearAsk | null; /** The line before it is long: only the question. */ brief?: boolean; busy: boolean; onOpen: () => void; onLast: (ask: NearAsk) => void }) {
  const last = brief ? null : asked;
  // A short name is said whole; a long one is never cut in half.
  const name = !last ? "" : last.place.short ?? (last.place.name.length <= 14 ? last.place.name : "last place");
  return (
    <div className={css.end}>
      <button type="button" className={css.ask} aria-haspopup="dialog" aria-label="New to Tanzania? Show us where you are going" onClick={onOpen}><MapIcon aria-hidden /><b>New <em>to Tanzania</em><u>here</u>?</b>{last || brief ? null : <span>Show us where you are going</span>}</button>
      {last ? <button type="button" className={css.last} disabled={busy} title={last.place.name} aria-label={`${last.place.name}, ${sizeWords(last)}. See the stays near it again`} onClick={() => onLast(last)}>{busy ? "Opening the map" : <><i>Back to </i><b>{name}</b></>}</button> : null}
    </div>
  );
}
