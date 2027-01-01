"use client";

import { useState, type ReactNode } from "react";
import { Check, Globe, Mail, Phone, UserRound, type LucideIcon } from "lucide-react";
import pay from "@/components/booking/pay/pay.module.css";
import css from "./confirm.module.css";

/** Nationality suggestions: Tanzania and the region first, then common visitor origins. Anything else is typed freely. */
const NATIONALITIES = [
  "Tanzanian", "Kenyan", "Ugandan", "Rwandan", "Burundian", "Congolese", "Zambian", "Malawian", "Mozambican",
  "South Sudanese", "Somali", "Ethiopian", "Comorian", "South African", "Zimbabwean", "Botswanan", "Namibian",
  "Nigerian", "Ghanaian", "Egyptian", "Moroccan", "Algerian", "Tunisian", "Sudanese", "Senegalese", "Cameroonian",
  "Ivorian", "Malagasy", "Mauritian", "Angolan",
  "British", "American", "Canadian", "German", "French", "Italian", "Spanish", "Dutch", "Belgian", "Swiss",
  "Swedish", "Norwegian", "Danish", "Finnish", "Irish", "Polish", "Portuguese", "Russian", "Ukrainian", "Czech",
  "Austrian", "Chinese", "Indian", "Pakistani", "Japanese", "Korean", "Emirati", "Saudi", "Omani", "Qatari",
  "Israeli", "Turkish", "Iranian", "Australian", "New Zealander", "Brazilian", "Mexican", "Argentine",
];

const SEXES = ["Male", "Female", "Other"] as const;
export type GuestValues = { name: string; phone: string; email: string; nationality: string; sex: (typeof SEXES)[number] | "" };

/** One field: its icon, its tick once it is right, and one line under it. */
function Field({ label, Icon, good, bad, note, children }: { label: string; Icon: LucideIcon; good: boolean; bad?: string | null; note?: ReactNode; children: ReactNode }) {
  return (
    <div className={css.cell}>
      <label className={pay.field} data-state={bad ? "bad" : good ? "good" : undefined}><span>{label}</span><Icon aria-hidden />{children}{good && !bad ? <i aria-hidden><Check /></i> : null}</label>
      {bad ? <p className={css.wrong} role="alert">{bad}</p> : note ? <p>{note}</p> : null}
    </div>
  );
}

/** Known nationalities as the guest types; anything else is kept as typed. */
function Nationality({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false), [cursor, setCursor] = useState(0);
  const q = value.trim().toLowerCase(), known = NATIONALITIES.some((n) => n.toLowerCase() === q);
  const starts = NATIONALITIES.filter((n) => n.toLowerCase().startsWith(q)), options = (q ? [...starts, ...NATIONALITIES.filter((n) => !starts.includes(n) && n.toLowerCase().includes(q))] : NATIONALITIES).slice(0, 7);
  const own = q.length >= 2 && !known ? value.trim() : null, all = own ? [...options, own] : options;
  const pick = (next: string) => { onChange(next); setOpen(false); };
  return (
    <div className={css.pick}>
      <Field label="Nationality" Icon={Globe} good={known || (Boolean(own) && !open)}>
        <input data-field-focus="" type="text" role="combobox" aria-expanded={open} aria-controls="nationality-options" aria-autocomplete="list" autoComplete="off" value={value} placeholder="Search, e.g. Tanzanian"
          onFocus={() => { setOpen(true); setCursor(0); }} onBlur={() => window.setTimeout(() => setOpen(false), 120)} onChange={(e) => { onChange(e.target.value); setOpen(true); setCursor(0); }}
          onKeyDown={(e) => {
            if (!open || !all.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(all.length - 1, c + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); pick(all[cursor] ?? value); }
            else if (e.key === "Escape") setOpen(false);
          }} />
      </Field>
      {open && all.length ? <ul id="nationality-options" role="listbox">{all.map((option, n) => <li key={option} role="option" aria-selected={n === cursor} onMouseDown={(e) => { e.preventDefault(); pick(option); }} onMouseEnter={() => setCursor(n)}>{option === own ? <>Use &ldquo;{own}&rdquo;</> : option}</li>)}</ul> : null}
    </div>
  );
}

/** Who is checking in. */
export default function GuestFields({ guest, phoneGood, phoneWrong, emailGood, emailWrong, onChange, onPhoneDone, onEmailDone }: {
  guest: GuestValues; phoneGood: boolean; phoneWrong: string | null; emailGood: boolean; emailWrong: string | null; onChange: (change: Partial<GuestValues>) => void; onPhoneDone: () => void; onEmailDone: () => void;
}) {
  return (
    <div className={css.fields}>
      <Field label="Full name" Icon={UserRound} good={guest.name.trim().length >= 3}><input data-field-focus="" type="text" value={guest.name} required autoComplete="name" placeholder="As on your ID" onChange={(e) => onChange({ name: e.target.value })} /></Field>
      <Field label="Phone number" Icon={Phone} good={phoneGood} bad={phoneWrong} note="So the property can reach you"><input data-field-focus="" type="tel" inputMode="tel" value={guest.phone} required autoComplete="tel" placeholder="07XX XXX XXX" aria-invalid={Boolean(phoneWrong)} onChange={(e) => onChange({ phone: e.target.value })} onBlur={onPhoneDone} /></Field>
      <Field label="Email, if you have one" Icon={Mail} good={emailGood} bad={emailWrong} note="For a copy of your booking"><input data-field-focus="" type="email" inputMode="email" value={guest.email} autoComplete="email" placeholder="you@example.com" aria-invalid={Boolean(emailWrong)} onChange={(e) => onChange({ email: e.target.value })} onBlur={onEmailDone} /></Field>
      <Nationality value={guest.nationality} onChange={(nationality) => onChange({ nationality })} />
      <div className={css.cell}><b id="guest-sex">Gender</b><div className={css.choice} role="radiogroup" aria-labelledby="guest-sex">{SEXES.map((sex) => <button key={sex} type="button" role="radio" aria-checked={guest.sex === sex} onClick={() => onChange({ sex })}>{sex}</button>)}</div></div>
    </div>
  );
}
