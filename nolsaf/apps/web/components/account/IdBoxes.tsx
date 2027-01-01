"use client";

import { Fragment, useState } from "react";
import { BookOpen, Eye, EyeOff, IdCard } from "lucide-react";
import css from "./id-boxes.module.css";

/** As printed on the card: birth date, then 5, 5 and 2. */
const GROUPS = [8, 5, 5, 2], DIGITS = 20;
type Kind = "nida" | "other";
const digitsOf = (value: string) => value.replace(/\D/g, "");
const kindOf = (value: string): Kind => (!value.trim() || (/^[\d\s-]+$/.test(value) && digitsOf(value).length === DIGITS) ? "nida" : "other");

/** Whether the number typed can be kept. */
export const idReady = (value: string, kind: Kind) => (kind === "nida" ? /^\d{20}$/.test(value) : /^[A-Z0-9][A-Z0-9/ -]{3,48}[A-Z0-9]$/i.test(value.trim()));

/** The ID number, one box a digit for the Tanzanian card, or one short box for a passport. */
export default function IdBoxes({ id, value, saved, onChange }: { id: string; value: string; saved: string; onChange: (value: string, ready: boolean) => void }) {
  const [kind, setKind] = useState<Kind>(() => kindOf(value || saved)), [seen, setSeen] = useState(false), [here, setHere] = useState(false);
  const typed = kind === "nida" ? digitsOf(value).slice(0, DIGITS) : value, changed = value.trim() !== saved.trim();
  // A saved number stays hidden until asked for. One being typed has to be read.
  const open = seen || changed, left = DIGITS - typed.length;
  const pick = (next: Kind) => { if (next === kind) return; setKind(next); const back = kindOf(saved) === next ? saved : ""; onChange(back, false); };
  let at = 0;
  return (
    <div className={css.id}>
      <div className={css.kinds} role="group" aria-label="Which ID">
        <button type="button" aria-pressed={kind === "nida"} onClick={() => pick("nida")}><IdCard aria-hidden />National ID</button>
        <button type="button" aria-pressed={kind === "other"} onClick={() => pick("other")}><BookOpen aria-hidden />Passport or other</button>
      </div>
      <div className={css.line}>
        {kind === "nida" ? (
          <div className={css.boxes} data-here={here || undefined}>
            <div aria-hidden>
              {GROUPS.map((size, group) => <Fragment key={group}>{group ? <u /> : null}<span>{Array.from({ length: size }, () => { const n = at++; return <i key={n} data-full={n < typed.length || undefined} data-now={(here && n === Math.min(typed.length, DIGITS - 1)) || undefined}>{n < typed.length ? (open ? typed[n] : "•") : ""}</i>; })}</span></Fragment>)}
            </div>
            <input id={id} data-field-focus type={open ? "text" : "password"} inputMode="numeric" autoComplete="off" spellCheck={false} aria-label="National ID number, 20 digits" value={typed}
              onFocus={() => setHere(true)} onBlur={() => setHere(false)}
              onSelect={({ currentTarget: box }) => { if (box.selectionStart === box.selectionEnd && box.selectionStart !== typed.length) box.setSelectionRange(typed.length, typed.length); }}
              onChange={(event) => { const next = digitsOf(event.target.value).slice(0, DIGITS); onChange(next, idReady(next, "nida")); }} />
          </div>
        ) : (
          <input id={id} data-field-focus className={css.one} type={open ? "text" : "password"} maxLength={50} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label="Passport or ID number" placeholder="AB123456" value={typed}
            onChange={(event) => { const next = event.target.value.toUpperCase(); onChange(next, idReady(next, "other")); }} />
        )}
        {saved && !changed ? <button type="button" className={css.eye} aria-pressed={seen} aria-label={seen ? "Hide the number" : "Show the number"} onClick={() => setSeen(!seen)}>{seen ? <EyeOff aria-hidden /> : <Eye aria-hidden />}</button> : null}
      </div>
      <p>{kind === "other" ? "As written on the document." : !typed ? "20 digits, starting with your birth date." : left ? `${left} more ${left === 1 ? "digit" : "digits"}` : changed ? "All 20 digits are in." : "The number we have for you."}</p>
    </div>
  );
}
