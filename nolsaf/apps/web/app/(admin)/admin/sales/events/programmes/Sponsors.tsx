"use client";

import { useState, type CSSProperties } from "react";
import Image from "next/image";
import { BadgeCheck, Check, HandCoins, FileSignature, FileText, FileWarning, Flag, Landmark, Loader2, Smartphone, Trophy, Undo2, type LucideIcon } from "lucide-react";
import { Note } from "@/components/admin/sales/SalesCard";
import SalesDialog, { dialogPrimary } from "@/components/sales/SalesDialog";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import Contract from "./Contract";
import { LOGO, PROVIDERS, ROLE, addMonths, daysApart, inWords, sameWords, tsh, type Programme, type Role, type Sponsor } from "./model";
import { RANK } from "./deals";
import { DealForm, Ladder, Medal, useDeals } from "./Value";
import css from "./sponsors.module.css";
import value from "./value.module.css";

const ROLES = Object.keys(ROLE) as Role[];
const ICON: Record<Role, LucideIcon> = { TITLE: Trophy, BANK: Landmark, WALLET: Smartphone };
type Draft = Record<Role, { name: string; provider: string }>;
export type Named = Pick<Sponsor, "name" | "role" | "provider">;

/** From the signing day to the last day the contract is needed: how far it reaches, and what is missing. */
function Reach({ sponsor, event, until }: { sponsor: Sponsor; event: string | null; until: string | null }) {
  const from = sponsor.signedOn!, ends = sponsor.endsOn;
  if (!ends) return <p className={css.dates}><span>Signed <b>{inWords(from)}</b></span></p>;
  const last = until && until > ends ? until : ends, all = Math.max(1, daysApart(from, last)), at = (day: string) => `${Math.max(0, Math.min(100, (daysApart(from, day) / all) * 100))}%`, short = until ? daysApart(ends, until) : 0;
  return (
    <div className={css.reach} data-short={short > 0 || undefined}>
      <div className={css.bar} aria-hidden style={{ "--end": at(ends) } as CSSProperties}><i />{event && event > from && event < last ? <em style={{ left: at(event) }}><Flag /></em> : null}</div>
      <p className={css.dates}><span>Signed <b>{inWords(from)}</b></span><span>Ends <b>{inWords(ends)}</b></span></p>
      {until ? <p className={css.verdict}>{short > 0 ? <FileWarning aria-hidden /> : <Check aria-hidden />}<span>{short > 0 ? <><b>Ends {short} {short === 1 ? "day" : "days"} too early.</b> It is needed until {inWords(until)}.</> : `Reaches ${inWords(until)}, the last day it is needed.`}</span></p> : null}
    </div>
  );
}

/** Who NoLSAF is talking to, and who has signed. A name stays with admins until its contract is recorded. */
export default function Sponsors({ data, onSave, onChanged }: { data: Programme; onSave: (sponsors: Named[]) => Promise<string | null>; onChanged: () => Promise<void> }) {
  const { sponsors, programme } = data, saved = (role: Role) => sponsors.find((s) => s.role === role), url = `/api/admin/sales/programmes/${programme.key}/sponsors`;
  const [draft, setDraft] = useState<Draft>(() => Object.fromEntries(ROLES.map((role) => [role, { name: saved(role)?.name ?? "", provider: saved(role)?.provider ?? "" }])) as Draft);
  const base = `/api/admin/sales/programmes/${programme.key}`, deals = useDeals(base), [pricing, setPricing] = useState<Role | null>(null), dealOf = (role: Role) => deals.found?.deals.find((d) => d.role === role) ?? null;
  /** What a partner pays, or a place to write it. */
  const pays = (role: Role) => { const d = dealOf(role); return !deals.found ? null : <button type="button" className={value.pays} data-none={!d || undefined} onClick={() => setPricing(role)}>{d ? <><Medal rank={d.rank} /><span><b>{tsh(d.cash)}</b><span data-warm={d.late ? "" : undefined}>{RANK[d.rank].label}, {d.late ? `${tsh(d.late)} late` : `${tsh(d.received)} received`}</span></span></> : <><HandCoins aria-hidden /><span><b>Write what they pay</b></span></>}</button>; };
  const [busy, setBusy] = useState(""), [signing, setSigning] = useState<Sponsor | null>(null), [undo, setUndo] = useState<Sponsor | null>(null);
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null), { keep } = useFinanceRetry();
  const lastDay = data.lastDay ?? data.firstDay;
  /** Payouts through a bank or wallet go on after the event; the main sponsor is needed only for the event itself. */
  const needed = (role: Role) => (!lastDay ? null : role === "TITLE" ? lastDay : addMonths(lastDay, programme.settings.routeMonths));
  const eventName = (name: string) => sameWords(name, programme.title) || sameWords(name, data.event.name);
  const put = (role: Role, name: string, provider = "") => { setDraft((now) => ({ ...now, [role]: { name, provider } })); setNote(null); };

  /** Saves the names. Asked from "They have signed", it goes on to the contract. */
  const save = async (role: Role, thenSign: boolean) => {
    const mine = draft[role], s = saved(role), sponsor: Sponsor = { role, name: mine.name.trim(), provider: mine.provider || null, signedOn: null, endsOn: null, contract: null, hasFile: false };
    if (!s || s.name !== sponsor.name || (s.provider ?? null) !== sponsor.provider) {
      setBusy(`save${role}${thenSign}`);
      // Every other sponsor goes back exactly as it is kept, so a half-written name elsewhere is not saved with this one.
      const problem = await onSave(ROLES.flatMap((r): Named[] => { const one = r === role ? sponsor : saved(r); return one?.name ? [{ role: r, name: one.name, provider: one.provider }] : []; }));
      setBusy("");
      if (problem) { setNote({ bad: true, text: problem }); return; }
      setNote({ bad: false, text: sponsor.name ? `${sponsor.name} is saved. Only admins see the name until the contract is signed.` : "Saved" });
    }
    if (thenSign) setSigning(sponsor);
  };
  const failed = (cause: any, again: () => void) => { if (!keep(cause, again)) setNote({ bad: true, text: cause?.response?.data?.error || "That did not work. Please try again." }); setBusy(""); };
  const read = async (role: Role) => {
    setBusy(`read${role}`); setNote(null);
    try { const link = (await apiClient.get<{ url: string }>(`${url}/${role}/contract`)).data.url; if (/^https:\/\//.test(link)) window.open(link, "_blank", "noopener,noreferrer"); setBusy(""); } catch (cause) { failed(cause, () => void read(role)); }
  };
  const takeBack = async (role: Role) => {
    setBusy(`undo${role}`); setNote(null);
    try { await apiClient.delete(`${url}/${role}/contract`); setUndo(null); await onChanged(); void deals.load(); setBusy(""); } catch (cause) { setUndo(null); failed(cause, () => void takeBack(role)); }
  };
  const canUndo = !["JOINING", "SELLING"].includes(programme.status) && !data.owners.some((o) => o.state === "JOINED");

  return (
    <div className={css.sheet}>
      <Note bad={note?.bad} text={note?.text ?? ""} onClose={() => setNote(null)} />
      <ol className={css.roles}>
        {ROLES.map((role) => {
          const s = saved(role), mine = draft[role], signed = Boolean(s?.signedOn), Icon = ICON[role], logo = signed && s?.provider ? LOGO[s.provider] : null, name = mine.name.trim();
          const changed = name !== (s?.name ?? "") || mine.provider !== (s?.provider ?? ""), ready = name.length > 1 && (role === "TITLE" || Boolean(mine.provider)), wrong = eventName(signed ? s!.name : name);
          return (
            <li key={role} data-signed={signed || undefined} data-talking={(!signed && Boolean(s)) || undefined}>
              <header><i aria-hidden><Icon /></i><span>{signed ? <><BadgeCheck aria-hidden />Signed</> : s ? "Talking" : "Nobody yet"}</span></header>
              <h2>{ROLE[role].label}</h2><p className={css.what}>{ROLE[role].note}</p>
              {signed ? (
                <>
                  <p className={css.name}>{logo ? <Image src={logo} alt="" width={40} height={40} /> : null}<b>{s!.name}</b></p>
                  {wrong ? <p className={css.wrong}>This is the event&apos;s name, not a company. Take it back and write who sponsors it.</p> : null}
                  <Reach sponsor={s!} event={data.firstDay} until={needed(role)} />
                  {pays(role)}
                  <div className={css.acts}>
                    {s!.hasFile ? <button type="button" disabled={Boolean(busy)} onClick={() => void read(role)}>{busy === `read${role}` ? <Loader2 className={pay.spin} aria-hidden /> : <FileText aria-hidden />}Open the contract</button> : s!.contract ? <span><FileText aria-hidden />Contract {s!.contract}</span> : <span><FileWarning aria-hidden />No number</span>}
                    {canUndo ? <button type="button" data-bad="" onClick={() => setUndo(s!)}><Undo2 aria-hidden />Recorded by mistake</button> : null}
                  </div>
                </>
              ) : (
                <>
                  {role === "TITLE" ? <label className={css.write}><span>Company</span><input data-field-focus="" maxLength={80} placeholder="For example CRDB Bank" value={mine.name} onChange={(e) => put(role, e.target.value)} /></label>
                    : <div className={css.pick} role="group" aria-label={`Choose the ${ROLE[role].label.toLowerCase()}`}>{PROVIDERS[role].map(([key, label]) => { const on = mine.provider === key; return <button key={key} type="button" aria-pressed={on} onClick={() => (on ? put(role, "") : put(role, label, key))}>{LOGO[key] ? <Image src={LOGO[key]} alt="" width={34} height={34} /> : <i aria-hidden><Icon /></i>}<span>{label}</span>{on ? <Check aria-hidden /> : null}</button>; })}</div>}
                  {wrong ? <p className={css.wrong}>This is the event&apos;s name. Write the company that pays.</p> : null}
                  {ready && !wrong || changed && !name ? <div className={css.next}>
                    {changed ? <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => void save(role, false)}>{busy === `save${role}false` ? <Loader2 className={pay.spin} aria-hidden /> : null}{name ? "Save for now" : "Take the name off"}</button> : null}
                    {name ? <button type="button" className={pay.go} disabled={Boolean(busy)} onClick={() => void save(role, true)}>{busy === `save${role}true` ? <Loader2 className={pay.spin} aria-hidden /> : <FileSignature aria-hidden />}They have signed</button> : null}
                  </div> : null}
                </>
              )}
            </li>
          );
        })}
      </ol>
      <Ladder data={data} url={base} {...deals} />
      {pricing && deals.found && saved(pricing) ? <DealForm data={data} url={base} ranks={deals.found.ranks} role={pricing} partner={saved(pricing)!.name} deal={dealOf(pricing)} onClose={() => setPricing(null)} onDone={() => { setPricing(null); void deals.load(); }} /> : null}
      {signing ? <Contract url={`${url}/${signing.role}/contract`} sponsor={signing} until={needed(signing.role)} onClose={() => setSigning(null)} onDone={() => { setSigning(null); setNote(null); void onChanged(); void deals.load(); }} /> : null}
      {undo ? <SalesDialog title={`Take back ${undo.name}?`} note={ROLE[undo.role].label} onClose={() => setUndo(null)} footer={<button type="button" className={dialogPrimary} disabled={Boolean(busy)} onClick={() => void takeBack(undo.role)}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}Take it back</button>}>
        <p className="m-0 text-sm leading-6 text-neutral-700">The contract is no longer counted as signed, and the name goes back to admins only.{programme.status === "INVITING" ? " Owners stop seeing the programme until you open it again." : ""} What was recorded stays in the audit log.</p>
      </SalesDialog> : null}
    </div>
  );
}
