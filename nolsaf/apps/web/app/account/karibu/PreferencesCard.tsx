"use client";

import { useEffect, useMemo, useState } from "react";
import { Cake, CandyOff, Check, Cherry, Citrus, Coffee, ConciergeBell, CupSoda, GlassWater, Leaf, Lock, MilkOff, NutOff, type LucideIcon } from "lucide-react";
import api from "@/lib/apiClient";
import { Switch } from "@/components/account-security/parts";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import css from "./karibu.module.css";

export type KaribuPreferences = {
  celebrateOptIn: boolean;
  birthday: { day: number; month: number } | null;
  drinkLikes: string[];
  dietaryTags: string[];
  dietaryNote: string | null;
  shareWithProperty: boolean;
  updatedAt: string | null;
};

type Choice = { key: string; text: string; Icon: LucideIcon };
const DRINKS: Choice[] = [{ key: "TEA_COFFEE", text: "Tea or coffee", Icon: Coffee }, { key: "FRESH_JUICE", text: "Fresh juice", Icon: Citrus }, { key: "SOFT_DRINK", text: "Soft drink", Icon: CupSoda }, { key: "WATER", text: "Water", Icon: GlassWater }, { key: "MOCKTAIL", text: "Mocktail", Icon: Cherry }];
const DIETARY: Choice[] = [{ key: "NO_SUGAR", text: "No sugar", Icon: CandyOff }, { key: "LACTOSE_FREE", text: "Lactose-free", Icon: MilkOff }, { key: "NUT_ALLERGY", text: "Nut allergy", Icon: NutOff }, { key: "VEGETARIAN", text: "Vegetarian", Icon: Leaf }];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function Tray({ options, chosen, onChange, label, warm }: { options: Choice[]; chosen: string[]; onChange: (next: string[]) => void; label: string; warm?: boolean }) {
  return (
    <div className={css.tray} role="group" aria-label={label} data-warm={warm || undefined}>
      {options.map(({ key, text, Icon }) => <button key={key} type="button" aria-pressed={chosen.includes(key)} onClick={() => onChange(toggle(chosen, key))}><i aria-hidden><Icon />{chosen.includes(key) ? <em><Check /></em> : null}</i>{text}</button>)}
    </div>
  );
}

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/** Optional guest preferences for Karibu (docs/KARIBU_BY_NOLSAF.md section 14.2). Everything starts off. */
export default function PreferencesCard({ initial, onChange }: { initial: KaribuPreferences; onChange: (next: KaribuPreferences) => void }) {
  const [draft, setDraft] = useState<KaribuPreferences>(initial);
  const [birthdayIsMine, setBirthdayIsMine] = useState(!!initial.birthday);
  const [saving, setSaving] = useState<"" | "save" | "clear">("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => { setDraft(initial); setBirthdayIsMine(!!initial.birthday); }, [initial]);

  const dirty = useMemo(() => {
    const pick = (p: KaribuPreferences) => JSON.stringify({ ...p, updatedAt: null, drinkLikes: [...p.drinkLikes].sort(), dietaryTags: [...p.dietaryTags].sort(), dietaryNote: p.dietaryNote?.trim() || null });
    return pick(draft) !== pick(initial);
  }, [draft, initial]);
  const hasAnything = initial.celebrateOptIn || initial.shareWithProperty || initial.drinkLikes.length > 0 || initial.dietaryTags.length > 0 || !!initial.dietaryNote;
  const set = (patch: Partial<KaribuPreferences>) => { setDraft((d) => ({ ...d, ...patch })); setStatus(null); };
  const birthdayIncomplete = draft.celebrateOptIn && (!draft.birthday || !birthdayIsMine);
  const days = draft.birthday ? DAYS_IN[draft.birthday.month - 1] : 31;

  async function save() {
    if (birthdayIncomplete) return setStatus({ tone: "error", text: "Add your birthday and confirm it is yours, or switch celebrating off." });
    setSaving("save");
    try {
      const { data } = await api.put("/api/customer/karibu/preferences", {
        celebrateOptIn: draft.celebrateOptIn,
        birthday: draft.celebrateOptIn ? draft.birthday : null,
        birthdayIsMine,
        drinkLikes: draft.drinkLikes,
        dietaryTags: draft.dietaryTags,
        dietaryNote: draft.dietaryNote?.trim() || null,
        shareWithProperty: draft.shareWithProperty,
      });
      onChange(data.preferences);
      setStatus({ tone: "ok", text: "Saved" });
    } catch (cause: any) {
      setStatus({ tone: "error", text: cause?.response?.data?.error || "Your preferences could not be saved. Try again." });
    } finally {
      setSaving("");
    }
  }

  async function clearAll() {
    setSaving("clear");
    try {
      const { data } = await api.delete("/api/customer/karibu/preferences");
      onChange(data.preferences);
      setConfirmClear(false);
      setStatus({ tone: "ok", text: "All preferences cleared" });
    } catch (cause: any) {
      setStatus({ tone: "error", text: cause?.response?.data?.error || "Your preferences could not be cleared. Try again." });
    } finally {
      setSaving("");
    }
  }

  const picked = (options: Choice[], keys: string[]) => options.filter(({ key }) => keys.includes(key));
  const drinks = picked(DRINKS, draft.drinkLikes), needs = picked(DIETARY, draft.dietaryTags), extra = draft.dietaryNote?.trim();

  return (
    <section id="preferences" className={`${pay.part} ${css.prefs}`} aria-label="Your welcome">
      <div className={css.choose}>
        <header><h2>How should we welcome you?</h2><p>Touch what suits you. All of it is optional.</p></header>
        <div>
          <h3>I enjoy</h3>
          <Tray label="Drinks I enjoy" options={DRINKS} chosen={draft.drinkLikes} onChange={(drinkLikes) => set({ drinkLikes })} />
        </div>
        <div>
          <h3>Please avoid or respect</h3>
          <Tray warm label="Dietary needs or allergies" options={DIETARY} chosen={draft.dietaryTags} onChange={(dietaryTags) => set({ dietaryTags })} />
          <input className={css.note} data-field-focus value={draft.dietaryNote ?? ""} onChange={(e) => set({ dietaryNote: e.target.value })} maxLength={200} placeholder="Anything else, for example no ice" aria-label="Dietary note" />
        </div>
        <div className={css.day2}>
          <i aria-hidden data-on={draft.celebrateOptIn || undefined}><Cake /></i>
          <div><b>Celebrate my birthday</b><span>If a stay falls on it, we may mark it with you.</span></div>
          <Switch on={draft.celebrateOptIn} onChange={(on) => set({ celebrateOptIn: on })} label="Celebrate my birthday" />
          {draft.celebrateOptIn ? (
            <div className={css.birthday}>
              <select data-field-focus aria-label="Birthday day" value={draft.birthday?.day ?? ""} onChange={(e) => set({ birthday: { day: Number(e.target.value), month: draft.birthday?.month ?? 1 } })}>
                <option value="" disabled>Day</option>
                {Array.from({ length: days }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <select data-field-focus aria-label="Birthday month" value={draft.birthday?.month ?? ""} onChange={(e) => {
                const month = Number(e.target.value);
                set({ birthday: { month, day: Math.min(draft.birthday?.day ?? 1, DAYS_IN[month - 1]) } });
              }}>
                <option value="" disabled>Month</option>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
              <label><input type="checkbox" checked={birthdayIsMine} onChange={() => { setBirthdayIsMine(!birthdayIsMine); setStatus(null); }} />This is my own birthday</label>
              <small>We never ask for the year.</small>
            </div>
          ) : null}
        </div>
      </div>

      <aside className={css.desk} aria-label="Your welcome card">
        <div className={css.welcome} data-shared={draft.shareWithProperty || undefined}>
          <ConciergeBell aria-hidden />
          <h3>Karibu</h3>
          <p>{drinks.length ? <>I would love <b>{drinks.map(({ text }) => text.toLowerCase()).join(", ")}</b>.</> : "Surprise me with something to drink."}</p>
          {needs.length || extra ? <p data-warm>Please remember: <b>{[...needs.map(({ text }) => text.toLowerCase()), extra].filter(Boolean).join(", ")}</b>.</p> : null}
        </div>
        <div className={css.share}>
          <div><b>{draft.shareWithProperty ? "Staff can read this card" : <><Lock aria-hidden />Staff cannot read this card</>}</b><span>{draft.shareWithProperty ? "Only where you stay, only during your stay." : "Turn it on to share it during your stay only."}</span></div>
          <Switch on={draft.shareWithProperty} onChange={(on) => set({ shareWithProperty: on })} label="Share with the property I stay at" />
        </div>
        <button type="button" className={pay.go} onClick={() => void save()} disabled={!dirty || !!saving || birthdayIncomplete}><Check aria-hidden />{saving === "save" ? "Saving" : dirty || !hasAnything ? "Save my card" : "Saved"}</button>
        {status ? <p className={css.said} role={status.tone === "error" ? "alert" : "status"} data-tone={status.tone}>{status.text}</p> : null}
        <p className={css.said}>
          Never used for marketing.{" "}
          {confirmClear ? <>Clear everything? <button type="button" className={css.text} data-warm onClick={() => void clearAll()} disabled={!!saving}>{saving === "clear" ? "Clearing" : "Yes, clear"}</button> <button type="button" className={css.text} onClick={() => setConfirmClear(false)}>Keep</button></>
            : hasAnything ? <button type="button" className={css.text} onClick={() => setConfirmClear(true)}>Clear my card</button> : null}
        </p>
      </aside>
    </section>
  );
}
