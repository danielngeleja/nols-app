"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RotateCcw, Route as Road } from "lucide-react";
import { Dot, Note, Waiting } from "@/components/admin/sales/SalesCard";
import apiClient from "@/lib/apiClient";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import { inWords, n, tsh } from "./model";
import css from "./programmes.module.css";
import run from "./run.module.css";

export type RouteState = "READY" | "WAITING" | "FALLBACK" | "MISSING" | "FOLLOWS" | "PAUSED" | "ENDED";
type Place = { ref: string; title: string; owner: string | null; state: RouteState; sponsor: string | null; account: string | null; until: string | null; waitsUntil: string | null; why: string | null; hasUsual: boolean; paid: number; elsewhere: number; rooms: number; roomsShort: number };

const SAYS: Record<RouteState, { label: string; tone?: "good" | "held" | "bad" | "moving"; kind: string }> = {
  READY: { label: "Ready", tone: "good", kind: "good" }, WAITING: { label: "72-hour wait", tone: "moving", kind: "moving" }, FOLLOWS: { label: "On another event", tone: "moving", kind: "moving" },
  FALLBACK: { label: "On usual account", tone: "held", kind: "held" }, PAUSED: { label: "Place not live", tone: "held", kind: "held" }, MISSING: { label: "No account", tone: "bad", kind: "bad" }, ENDED: { label: "Ended", kind: "end" },
};
const ORDER: RouteState[] = ["MISSING", "FALLBACK", "PAUSED", "WAITING", "FOLLOWS", "READY", "ENDED"];
const message = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";
const eat = (at: string) => `${new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} EAT`;

/** Where every joined place is paid. What needs a person comes first. */
export default function Route({ url }: { url: string }) {
  const [places, setPlaces] = useState<Place[] | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(""), [only, setOnly] = useState<RouteState | "">("");
  const { keep } = useFinanceRetry();
  const load = useCallback(() => apiClient.get<{ places: Place[] }>(`${url}/route`).then(({ data }) => { setPlaces([...data.places].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))); setError(""); }).catch((cause) => setError(message(cause))), [url]);
  useEffect(() => { void load(); }, [load]);
  const again = async (place: Place) => {
    setBusy(place.ref); setError("");
    try { await apiClient.post(`${url}/route/${place.ref}/try-again`, {}); await load(); } catch (cause) { if (!keep(cause, () => void again(place))) setError(message(cause)); }
    setBusy("");
  };
  if (!places) return error ? <Note bad text={error} /> : <Waiting label="Loading accounts" />;
  if (!places.length) return <div className={css.none}><i aria-hidden><Road size={20} /></i><b>No place has joined yet</b><span>Each place is here with its account once its owner accepts the terms.</span></div>;
  const counts = ORDER.map((state) => [state, places.filter((p) => p.state === state).length] as const).filter(([, count]) => count);
  const sent = places.reduce((sum, p) => sum + p.paid, 0), elsewhere = places.reduce((sum, p) => sum + p.elsewhere, 0), shown = only ? places.filter((p) => p.state === only) : places;
  return (
    <>
      <div className={run.bar}>
        <div aria-hidden>{counts.map(([state, count]) => <i key={state} data-kind={SAYS[state].kind} style={{ flexGrow: count }} />)}</div>
        <p role="group" aria-label="Where places are paid">{counts.map(([state, count]) => <button key={state} type="button" data-kind={SAYS[state].kind} aria-pressed={only === state} onClick={() => setOnly(only === state ? "" : state)}><b>{n(count)}</b>{SAYS[state].label}</button>)}</p>
      </div>
      <Note bad text={error} onClose={() => setError("")} />
      <table className={`${css.table} ${run.routes}`}>
        <thead><tr><th>Place</th><th>Paid to</th><th>Until</th><th>Paid so far</th><th>Rooms kept</th><th>Now</th></tr></thead>
        <tbody>{shown.map((p) => (
          <tr key={p.ref}>
            <td><b>{p.title}</b><small>{p.owner}</small></td>
            <td data-name="Paid to">{p.account ? <>{p.account}<small>{p.sponsor}</small></> : <span className={run.nil}>None</span>}</td>
            <td className={css.num} data-name="Until">{inWords(p.until)}</td>
            <td className={css.num} data-name="Paid so far">{p.paid || p.elsewhere ? <>{tsh(p.paid)}{p.elsewhere ? <small data-warm="">{tsh(p.elsewhere)} on the usual account</small> : null}</> : <span className={run.nil}>Nothing yet</span>}</td>
            <td className={css.num} data-name="Rooms kept">{n(p.rooms)}{p.roomsShort ? <small data-warm="">{n(p.roomsShort)} missing, not promoted</small> : null}</td>
            <td data-answer=""><Dot tone={SAYS[p.state].tone}>{SAYS[p.state].label}</Dot>
              {p.state === "WAITING" && p.waitsUntil ? <small>Opens {eat(p.waitsUntil)}</small> : p.state === "ENDED" && p.why ? <small className={run.why}>{p.why}</small> : p.state === "MISSING" ? <small>{p.hasUsual ? "Paid to the usual account" : "This owner has no account at all"}</small> : null}
              {p.state === "FALLBACK" ? <button type="button" className={`${css.go} ${run.again}`} disabled={busy === p.ref} onClick={() => void again(p)}>{busy === p.ref ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : <RotateCcw className="h-3 w-3" aria-hidden />}Try {p.sponsor} again</button> : null}
            </td>
          </tr>
        ))}</tbody>
      </table>
      {sent || elsewhere ? <p className={css.count}><Road aria-hidden />{tsh(sent)} arrived through sponsors{elsewhere ? `, ${tsh(elsewhere)} on usual accounts` : ""}.</p> : null}
    </>
  );
}
