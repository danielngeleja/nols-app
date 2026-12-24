"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import api from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import { WORDS, country, day, dayTime, many, said, usd, type EstimateParts, type Recent } from "./model";
import css from "./nolscope.module.css";

/** One estimate as the traveller saw it: the stops on a line, then where the money goes. */
export default function EstimatePopup({ estimate, onClose }: { estimate: Recent; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [parts, setParts] = useState<EstimateParts | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => { box.current?.showModal(); }, []);
  useEffect(() => {
    let here = true;
    setFailed(null);
    api.get<EstimateParts>(`/api/admin/nolscope/estimates/${encodeURIComponent(estimate.reference)}`).then((answer) => { if (here) setParts(answer.data); }, (error) => { if (here) setFailed(error); });
    return () => { here = false; };
  }, [estimate.reference, turn]);

  const rows = parts ? Object.entries(parts.parts).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]) : [], most = Math.max(1, ...rows.map(([, value]) => value));
  const facts = [many(estimate.people, "person", "people"), WORDS[estimate.tier] ?? said(estimate.tier), estimate.transport ? said(estimate.transport) : "Any transport", estimate.from === "app" ? "Phone app" : estimate.from === "web" ? "Website" : null, estimate.account ? "Has an account" : "Guest"].filter(Boolean);
  return (
    <dialog ref={box} className={css.popup} aria-labelledby="estimate-title" onClose={onClose} onClick={(event) => { if (event.target === box.current) box.current.close(); }}>
      <header><i className={css.flag}>{estimate.country === "XX" ? "?" : estimate.country}</i><div><h2 id="estimate-title">{country(estimate.country)}, from {day(estimate.start)}</h2><p>Priced {dayTime(estimate.at)} EAT</p></div><button type="button" onClick={() => box.current?.close()} aria-label="Close"><X aria-hidden /></button></header>
      <ol className={css.trip}>{estimate.stops.map((stop, i) => <li key={i}><i>{stop.days ?? ""}</i><b>{stop.name}</b><span>{stop.days ? (stop.days === 1 ? "night" : "nights") : ""}</span></li>)}</ol>
      <p className={css.facts}>{facts.map((fact) => <span key={fact}>{fact}</span>)}</p>
      {failed ? <PageProblem compact what="estimate" cause={failed} onRetry={() => setTurn((now) => now + 1)} />
        : !parts ? <p className={css.wait} role="status"><i className={css.scan} aria-hidden />Opening the prices</p>
        : (
          <div className={css.bill}>
            <p><b>{usd(parts.total)}</b><span>{usd(parts.min)} to {usd(parts.max)}</span></p>
            <ul>{rows.map(([key, value]) => <li key={key}><span>{WORDS[key]}</span><i><em style={{ width: `${(value / most) * 100}%` }} /></i><b>{usd(value)}</b></li>)}</ul>
            {parts.activities.length > 0 && <p className={css.facts}>{parts.activities.map((name) => <span key={name}>{name}</span>)}</p>}
          </div>
        )}
    </dialog>
  );
}
