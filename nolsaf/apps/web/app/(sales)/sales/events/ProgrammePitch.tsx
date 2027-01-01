"use client";

import { useEffect, useState } from "react";
import { Check, Copy, HandHeart, MessageCircle } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { hostRank, keeps, pitch, shillings, type PartnerProgramme } from "@/lib/programmes";
import YourPlaces from "./YourPlaces";
import css from "./programme-pitch.module.css";

function Pitch({ programme }: { programme: PartnerProgramme }) {
  const [tongue, setTongue] = useState<"sw" | "en">("sw"), [copied, setCopied] = useState(false), [price, setPrice] = useState(80_000);
  const words = pitch(programme, tongue);
  // Owners can still be won for it.
  const asking = programme.joining !== "OVER";
  const copy = async () => { try { await navigator.clipboard.writeText(words); setCopied(true); setTimeout(() => setCopied(false), 2200); } catch { /* The words can still be selected. */ } };
  return (
    <article className={css.card} aria-label={programme.title}>
      <header><i aria-hidden><HandHeart /></i><div><h2>{programme.title}</h2><p>{!asking ? `${programme.where}, ${programme.dates}` : `Owners in ${programme.where} can ${programme.joining === "OPEN" ? "join" : "ask to host"}, ${programme.dates}`}</p></div>{programme.bonus ? <strong>{shillings(programme.bonus)}<small>for each place that hosts</small></strong> : null}</header>
      {!asking ? null : <div className={css.parts}>
        <section>
          <div className={css.tongue} role="group" aria-label="Language of the message">{([["sw", "Kiswahili"], ["en", "English"]] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={tongue === key} onClick={() => setTongue(key)}>{label}</button>)}</div>
          <p className={css.words} lang={tongue}>{words}</p>
          <div className={css.send}><a href={`https://wa.me/?text=${encodeURIComponent(words)}`} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden />WhatsApp</a><button type="button" onClick={() => void copy()}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />}<span aria-live="polite">{copied ? "Copied" : "Copy"}</span></button></div>
        </section>
        <section>
          <label className={css.price}><span>If their room is</span><b>TSh</b><input data-field-focus="" inputMode="numeric" aria-label="The owner's room price" value={price ? price.toLocaleString("en-US") : ""} onChange={(e) => setPrice(Number(e.target.value.replace(/\D/g, "").slice(0, 8)))} /></label>
          <ol className={css.levels}>{programme.levels.map((level) => <li key={level}><b>{level}%</b><span>{programme.levels.length > 1 ? `${hostRank(level, programme.levels).name}, ` : ""}owner receives {shillings(keeps(price, level))}</span></li>)}</ol>
        </section>
      </div>}
      <YourPlaces programme={programme} />
      {!asking ? null : <p className={css.rule}>Say &quot;a chance to host&quot;. Never promise guests or money. Only the owner can answer, in their own account.</p>}
    </article>
  );
}

/** Events that still need hosts, with words ready for an owner. Shows nothing when there are none. */
export default function ProgrammePitch() {
  const [programmes, setProgrammes] = useState<PartnerProgramme[]>([]);
  useEffect(() => {
    let live = true;
    apiClient.get<{ programmes: PartnerProgramme[] }>("/api/sales/programmes").then(({ data }) => { if (live) setProgrammes(data.programmes ?? []); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return <>{programmes.map((programme) => <Pitch key={programme.key} programme={programme} />)}</>;
}
