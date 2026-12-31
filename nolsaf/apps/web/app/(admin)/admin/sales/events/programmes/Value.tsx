"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Award, Check, CircleAlert, FileSignature, FileText, Gift, ImagePlus, Loader2, LogOut, PencilLine, Plus, Printer, Trash2, Undo2, Upload, X } from "lucide-react";
import DatePickerField from "@/components/DatePickerField";
import { Note, Waiting } from "@/components/admin/sales/SalesCard";
import SalesDialog, { dialogField, dialogLabel, dialogPrimary, dialogSecondary } from "@/components/sales/SalesDialog";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import { logoOf } from "@/lib/backers";
import { uploadImageSigned } from "@/lib/cloudinarySignedUpload";
import { oneSponsorHtml, type OneSponsor } from "@/lib/sponsorReport";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import { sealAndPrint } from "../results/printEventReport";
import { RANK, RANKS, rankOf, type Deal, type Deals, type Rank, type Step } from "./deals";
import { ROLE, addDays, eatDay, inWords, n, sameWords, tsh, type Programme, type Role } from "./model";
import shared from "./programmes.module.css";
import css from "./value.module.css";

const message = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";
const today = () => eatDay(new Date().toISOString());
const digits = (text: string) => Number(text.replace(/\D/g, "").slice(0, 12));
const Alert = ({ text }: { text: string }) => (text ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{text}</p> : null);
const Busy = ({ on }: { on: boolean }) => (on ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null);
export const Medal = ({ rank }: { rank: Rank }) => <i className={css.medal} data-rank={rank} aria-hidden><Award /></i>;
function Face({ name, logo, provider, small }: { name: string; logo: string | null; provider: string | null; small?: boolean }) {
  const src = logoOf({ logo, provider });
  return <span className={css.face} data-small={small || undefined}>{src ? <Image src={src} alt="" width={44} height={44} unoptimized={Boolean(logo)} /> : <b aria-hidden>{name.slice(0, 1).toUpperCase()}</b>}</span>;
}

/** The money of all sponsors in one bar: what arrived, what is late, what is still to come. */
export function MoneyBar({ promised, received, late }: { promised: number; received: number; late: number }) {
  const parts = [["in", received, "received"], ["late", late, "late"], ["next", Math.max(0, promised - received - late), "to come"]] as const;
  return <div className={css.bar}><div aria-hidden>{parts.map(([key, value]) => (value ? <i key={key} data-kind={key} style={{ flexGrow: value }} /> : null))}</div><p>{parts.filter(([key, value]) => key !== "late" || value).map(([key, value, word]) => <span key={key} data-kind={key}><b>{tsh(value)}</b> {word}</span>)}</p></div>;
}

/** Half when it is signed, three tenths when tickets open, the rest after the report. A start: every part can change. */
function usualSteps(cash: number, data: Programme): Line[] {
  if (!cash) return [];
  const now = today(), later = (day: string) => (day < addDays(now, 21) ? addDays(now, 21) : day), last = data.lastDay ?? data.firstDay, first = Math.round(cash / 2), second = Math.round(cash * 0.3);
  return [{ label: "At signing", amount: first, dueOn: addDays(now, 7) }, { label: "When tickets open", amount: second, dueOn: later(data.programme.joinBy ?? (data.firstDay ? addDays(data.firstDay, -60) : addDays(now, 60))) }, { label: "After the report", amount: cash - first - second, dueOn: last ? addDays(last, 14) : addDays(now, 180) }].filter((s) => s.amount > 0);
}
type Line = { label: string; amount: number; dueOn: string };

/** What one sponsor agreed to: money in steps, goods apart. The rank follows the money as it is typed. */
export function DealForm({ data, url, ranks, role, partner, deal, onClose, onDone }: { data: Programme; url: string; ranks: Deals["ranks"]; role: Role | null; /** The partner's own name. */ partner?: string; deal: Deal | null; onClose: () => void; onDone: () => void }) {
  const paid = deal?.steps.filter((s) => s.receivedOn) ?? [], signed = Boolean(deal?.signedOn);
  const [name, setName] = useState(partner ?? deal?.name ?? ""), [cash, setCash] = useState(deal?.cash ?? 0), [goods, setGoods] = useState(deal?.goods ?? 0), [what, setWhat] = useState(deal?.goodsWhat ?? ""), [withGoods, setWithGoods] = useState(Boolean(deal?.goods));
  const [logo, setLogo] = useState(deal?.logo ?? null), [steps, setSteps] = useState<Line[]>(deal?.steps.filter((s) => !s.receivedOn).map(({ label, amount, dueOn }) => ({ label, amount, dueOn })) ?? []), [own, setOwn] = useState(Boolean(deal));
  const [reason, setReason] = useState(""), [rival, setRival] = useState(""), [busy, setBusy] = useState<"" | "save" | "logo">(""), [error, setError] = useState(""), layer = useRef<HTMLDivElement>(null), { keep } = useFinanceRetry();
  const total = steps.reduce((all, s) => all + s.amount, 0) + (deal?.received ?? 0), off = cash - total, rank = rankOf(cash, ranks), next = [...RANKS].reverse().find((r) => ranks[r] > cash), changed = signed && (cash !== deal!.cash || (withGoods ? goods : 0) !== deal!.goods);
  const typed = (value: number) => { setCash(value); if (!own) setSteps(usualSteps(value, data)); };
  const put = (at: number, part: Partial<Line>) => { setOwn(true); setSteps((now) => now.map((s, i) => (i === at ? { ...s, ...part } : s))); };
  const choose = async (file: File | undefined) => { if (!file) return; setBusy("logo"); setError(""); try { setLogo(await uploadImageSigned(file, "event-sponsors")); } catch (cause) { setError(cause instanceof Error ? cause.message : "The logo was not kept. Try again."); } setBusy(""); };
  const send = async (anyway = Boolean(rival)) => {
    setBusy("save"); setError("");
    const body = { role, ...(role ? {} : { name: name.trim() }), cash, goods: withGoods ? goods : 0, goodsWhat: withGoods && goods ? what.trim() : null, logo, steps: steps.map((s) => ({ ...s, label: s.label.trim() })), anyway, ...(changed ? { reason: reason.trim() } : {}) };
    try { await (deal ? apiClient.put(`${url}/deals/${deal.ref}`, body) : apiClient.post(`${url}/deals`, body)); onDone(); }
    catch (cause: any) { if (cause?.response?.data?.code === "RIVAL") setRival(message(cause)); else if (!keep(cause, () => void send(anyway))) setError(message(cause)); setBusy(""); }
  };
  const ready = name.trim().length > 1 && (cash > 0 || (withGoods && goods > 0) || !role) && off === 0 && steps.every((s) => s.label.trim().length > 1 && s.amount > 0 && s.dueOn) && (!withGoods || !goods || what.trim().length > 1) && (!changed || reason.trim().length > 4);
  return (
    <SalesDialog title={partner ? `What ${partner} pays` : deal ? deal.name : "Add a sponsor"} note={role ? ROLE[role].label : "A company that gives money or goods, without duties"} onClose={onClose}
      footer={<>{rival ? <button type="button" className={dialogSecondary} onClick={() => setRival("")}>Not now</button> : null}<button type="button" className={dialogPrimary} disabled={Boolean(busy) || !ready} onClick={() => void send()}><Busy on={busy === "save"} />{rival ? "Add it anyway" : "Save"}</button></>}>
      <Alert text={error} />
      {rival ? <p className={css.warn} role="alert"><CircleAlert aria-hidden />{rival}</p> : null}
      <div className={css.form}>
        <div className={css.who}>
          <label className={css.logo} title="PNG, JPG or WebP"><input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload the logo" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />{busy === "logo" ? <Loader2 className={pay.spin} aria-hidden /> : logoOf({ logo, provider: deal?.provider ?? null }) ? <Image src={logoOf({ logo, provider: deal?.provider ?? null })!} alt="" width={56} height={56} unoptimized={Boolean(logo)} /> : <><ImagePlus aria-hidden /><small>Logo</small></>}</label>
          {partner ? <p><b>{partner}</b></p> : <label className={dialogLabel}>Company<input data-field-focus="" value={name} disabled={signed} maxLength={80} placeholder="Sponsor's name" onChange={(e) => { setName(e.target.value); setRival(""); }} className={`${dialogField} h-10`} /></label>}
        </div>
        <label className={dialogLabel}>Money, without VAT<span className={css.sum}><em>TSh</em><input data-field-focus="" inputMode="numeric" value={cash ? n(cash) : ""} placeholder="0" onChange={(e) => typed(digits(e.target.value))} /></span></label>
        <p className={css.rank} aria-live="polite"><Medal rank={rank} /><span><b>{RANK[rank].label}</b>{RANK[rank].gets}</span>{next && cash ? <small>{tsh(ranks[next] - cash)} more for {RANK[next].label}</small> : null}</p>
        {cash ? <div className={css.steps}>
          <h3>Payments<span data-off={off !== 0 || undefined}>{off === 0 ? <><Check aria-hidden />Adds up</> : off > 0 ? `${tsh(off)} still to place` : `${tsh(-off)} too much`}</span></h3>
          <ol>
            {paid.map((s) => <li key={s.ref} data-paid=""><i aria-hidden><Check /></i><p><b>{s.label}</b>{tsh(s.amount)}, received {inWords(s.receivedOn)}</p></li>)}
            {steps.map((s, i) => <li key={i}><i aria-hidden>{paid.length + i + 1}</i><div>
              <input data-field-focus="" aria-label={`Payment ${i + 1}: when`} value={s.label} maxLength={80} onChange={(e) => put(i, { label: e.target.value })} />
              <span className={css.sum}><em>TSh</em><input data-field-focus="" inputMode="numeric" aria-label={`Payment ${i + 1}: amount`} value={s.amount ? n(s.amount) : ""} onChange={(e) => put(i, { amount: digits(e.target.value) })} /></span>
              <DatePickerField label={`Payment ${i + 1}: day`} placeholder="Day" value={s.dueOn} onChangeAction={(day) => put(i, { dueOn: day.slice(0, 10) })} allowPast twoMonths={false} squared strongBorder widthClassName="w-full" portalContainerRef={layer} />
            </div><button type="button" aria-label={`Remove payment ${i + 1}`} onClick={() => { setOwn(true); setSteps((now) => now.filter((_, at) => at !== i)); }}><X aria-hidden /></button></li>)}
          </ol>
          {steps.length < 12 ? <button type="button" className={css.more} onClick={() => { setOwn(true); setSteps((now) => [...now, { label: "", amount: Math.max(0, off), dueOn: "" }]); }}><Plus aria-hidden />Another payment</button> : null}
        </div> : null}
        {withGoods ? <div className={css.goods}><label className={dialogLabel}>Goods given<input data-field-focus="" value={what} maxLength={200} placeholder="For example 5,000 bottles of water" onChange={(e) => setWhat(e.target.value)} className={`${dialogField} h-10`} /></label><label className={dialogLabel}>Agreed value<span className={css.sum}><em>TSh</em><input data-field-focus="" inputMode="numeric" value={goods ? n(goods) : ""} placeholder="0" onChange={(e) => setGoods(digits(e.target.value))} /></span></label></div>
          : <button type="button" className={css.more} onClick={() => setWithGoods(true)}><Gift aria-hidden />They also give goods</button>}
        {changed ? <label className={dialogLabel}>Why a signed value changes<input data-field-focus="" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={`${dialogField} h-10`} /></label> : null}
      </div>
      <div ref={layer} />
    </SalesDialog>
  );
}

type Doing = { what: "arrived" | "undo"; step: Step } | { what: "sign" } | { what: "left" } | { what: "off" } | { what: "unsign" } | null;
/** One sponsor opened: its payments on one line, and what can be done now. */
function DealPopup({ deal, url, ranks, onEdit, onClose, onChanged }: { deal: Deal; url: string; ranks: Deals["ranks"]; onEdit: () => void; onClose: () => void; onChanged: (close?: boolean) => Promise<void> }) {
  const [doing, setDoing] = useState<Doing>(null), [day, setDay] = useState(today()), [text, setText] = useState(""), [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), layer = useRef<HTMLDivElement>(null), { keep } = useFinanceRetry();
  const start = (next: Doing) => { setDoing(next); setDay(today()); setText(""); setFile(null); setError(""); }, base = `${url}/deals/${deal.ref}`;
  const run = async (work: () => Promise<unknown>, close = false) => { setBusy(true); setError(""); try { await work(); setDoing(null); await onChanged(close); } catch (cause) { if (!keep(cause, () => void run(work, close))) setError(message(cause)); } setBusy(false); };
  const print = () => run(async () => {
    const { data } = await apiClient.get<OneSponsor>(`${base}/report`);
    if (!data.sealTicket) throw { response: { data: { error: data.level === "NONE" ? `${RANK[deal.rank].label} sponsors do not get a report.` : `The report can be printed after ${inWords(data.lastDay)}.` } } };
    const logo = logoOf(deal);
    const wrong = await sealAndPrint(data.sealTicket, `SPO-${(data.lastDay ?? "").replaceAll("-", "")}`, (details) => oneSponsorHtml(data, details, logo ? new URL(logo, window.location.origin).href : null));
    if (wrong) throw { response: { data: { error: wrong } } };
  });
  const open = () => run(async () => { const link = (await apiClient.get<{ url: string }>(`${base}/contract`)).data.url; if (/^https:\/\//.test(link)) window.open(link, "_blank", "noopener,noreferrer"); });
  const picker = <DatePickerField label="Day" placeholder="Choose the day" value={day} onChangeAction={(d) => setDay(d.slice(0, 10))} max={today()} allowPast twoMonths={false} squared strongBorder widthClassName="w-full mt-1.5" portalContainerRef={layer} />;
  const why = <label className={dialogLabel}>Reason<input data-field-focus="" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} className={`${dialogField} h-10`} /></label>;
  const go = (word: string, ok: boolean, work: () => Promise<unknown>, close = false) => <div className={css.do}><button type="button" className={dialogSecondary} disabled={busy} onClick={() => setDoing(null)}>Not now</button><button type="button" className={dialogPrimary} disabled={busy || !ok} onClick={() => void run(work, close)}><Busy on={busy} />{word}</button></div>;
  const reasonOk = text.trim().length > 4, live = !deal.ended;
  const next = [...RANKS].reverse().find((r) => ranks[r] > deal.cash), waiting = deal.steps.find((s) => !s.receivedOn), openStep = doing && "step" in doing ? doing.step.ref : null;
  return (
    <SalesDialog title={deal.name} note={deal.role ? ROLE[deal.role].label : "Sponsor"} onClose={onClose}
      footer={doing ? undefined : <>
        {live && !deal.role && deal.signedOn ? <button type="button" className={css.quiet} onClick={() => start({ what: "left" })}><LogOut aria-hidden />They left</button> : null}
        {live && !deal.received && (deal.role || !deal.signedOn) ? <button type="button" className={css.quiet} onClick={() => start({ what: "off" })}><Trash2 aria-hidden />Remove</button> : null}
        {live ? <button type="button" className={dialogSecondary} onClick={onEdit}><PencilLine className="h-3.5 w-3.5" aria-hidden />Change</button> : null}
        {deal.signedOn || deal.role ? <button type="button" className={dialogPrimary} disabled={busy} onClick={() => void print()}>{busy ? <Busy on /> : <Printer className="h-3.5 w-3.5" aria-hidden />}Report</button> : null}
      </>}>
      <Alert text={error} />
      <div className={css.top}><Face name={deal.name} logo={deal.logo} provider={deal.provider} /><p><small>{deal.cash ? "Agreed, without VAT" : "Gives goods"}</small><b>{deal.cash ? tsh(deal.cash) : tsh(deal.goods)}</b></p><span className={css.badge} data-rank={deal.rank}><Award aria-hidden />{RANK[deal.rank].label}</span></div>
      <p className={css.gets}>{RANK[deal.rank].gets}{next && live && !deal.signedOn ? <span>{tsh(ranks[next] - deal.cash)} more for {RANK[next].label}</span> : null}</p>
      {deal.ended ? <p className={css.warn}><LogOut aria-hidden />Left on {inWords(deal.ended)}. Nothing more is expected.</p> : deal.rival ? <p className={css.warn}><CircleAlert aria-hidden />Works against {deal.rival}, a partner of this event.</p> : null}

      <section className={css.sign} data-signed={deal.signedOn ? "" : undefined}>
        <div><i aria-hidden>{deal.signedOn ? <Check /> : <FileSignature />}</i><p><b>{deal.signedOn ? `Signed ${inWords(deal.signedOn)}` : "Not signed yet"}</b><small>{deal.signedOn ? (deal.ended ? "Guests no longer see the name" : "Guests can see the name") : deal.role ? "Record the contract on the partner" : "Guests do not see the name"}</small></p>
          {doing || deal.role ? null : deal.signedOn ? <span className={css.acts}>{deal.hasFile ? <button type="button" onClick={() => void open()}><FileText aria-hidden />Contract</button> : null}{live && !deal.received ? <button type="button" data-bad="" onClick={() => start({ what: "unsign" })}><Undo2 aria-hidden />Mistake</button> : null}</span>
            : live ? <button type="button" className={dialogPrimary} onClick={() => start({ what: "sign" })}>They have signed</button> : null}</div>
        {doing?.what === "sign" ? <div className={css.ask}><div className={dialogLabel}>Signed on{picker}</div>
          <label className={shared.file} data-has={file ? "" : undefined}><input type="file" accept="application/pdf" onChange={(e) => { const picked = e.target.files?.[0]; if (picked) { if (picked.type !== "application/pdf" || picked.size > 10_485_760) setError("Attach one PDF, up to 10 MB."); else { setFile(picked); setError(""); } } e.target.value = ""; }} />{file ? <FileText aria-hidden /> : <Upload aria-hidden />}<span><b>{file?.name ?? "Add the signed contract"}</b><small>PDF, up to 10 MB. Kept private</small></span></label>
          {go("Record the contract", Boolean(file && day), () => { const body = new FormData(); body.append("signedOn", day); body.append("file", file!); return apiClient.post(`${base}/contract`, body); })}</div> : null}
        {doing?.what === "unsign" ? <div className={css.ask}><p>The name goes back to admins only.</p>{go("Take it back", true, () => apiClient.delete(`${base}/contract`))}</div> : null}
      </section>

      {deal.steps.length ? <section className={css.paid}>
        <header><h3>Payments</h3><p><b>{tsh(deal.received)}</b> of {tsh(deal.cash)} received</p></header>
        <div className={css.parts} aria-hidden>{deal.steps.map((s) => <i key={s.ref} data-state={s.receivedOn ? "in" : s.late ? "late" : undefined} style={{ flexGrow: s.amount }} />)}</div>
        <ol>{deal.steps.map((s, i) => (
          <li key={s.ref} data-state={s.receivedOn ? "in" : s.late ? "late" : undefined} data-next={live && s === waiting ? "" : undefined}>
            <div><i aria-hidden>{s.receivedOn ? <Check /> : i + 1}</i>
              <p><b>{s.label}</b><small>{s.receivedOn ? `Received ${inWords(s.receivedOn)}, ${s.reference}` : `${s.late ? "Was due" : "Due"} ${inWords(s.dueOn)}`}</small></p>
              <span><b>{tsh(s.amount)}</b>{doing || !live ? null : s.receivedOn ? <button type="button" data-bad="" onClick={() => start({ what: "undo", step: s })}>Mistake</button> : deal.signedOn ? <button type="button" onClick={() => start({ what: "arrived", step: s })}>It arrived</button> : null}</span></div>
            {openStep !== s.ref ? null : doing!.what === "arrived" ? <div className={css.ask}><div className={css.two}><div className={dialogLabel}>Arrived on{picker}</div><label className={dialogLabel}>Bank reference<input data-field-focus="" value={text} maxLength={100} autoComplete="off" onChange={(e) => setText(e.target.value)} className={`${dialogField} mt-1.5 h-12`} /></label></div>{go("Record it", Boolean(day) && text.trim().length > 3, () => apiClient.post(`${url}/steps/${s.ref}/received`, { receivedOn: day, reference: text.trim() }))}</div>
              : <div className={css.ask}>{why}{go("Take it back", reasonOk, () => apiClient.post(`${url}/steps/${s.ref}/undo`, { reason: text.trim() }))}</div>}
          </li>
        ))}</ol>
      </section> : null}
      {deal.goods ? <p className={css.also}><Gift aria-hidden /><span><b>{deal.goodsWhat}</b><small>Goods, not counted as money</small></span><b>{tsh(deal.goods)}</b></p> : null}
      {doing?.what === "left" ? <div className={css.ask}><p>What it paid stays counted. What it had not paid is no longer expected, and guests stop seeing the name.</p>{why}{go("They left", reasonOk, () => apiClient.post(`${base}/end`, { reason: text.trim() }))}</div> : null}
      {doing?.what === "off" ? <div className={css.ask}><p>{deal.role ? "The value is removed. The partner itself stays." : "This sponsor never signed or paid. It is removed."}</p>{go("Remove", true, () => apiClient.delete(base), true)}</div> : null}
      <div ref={layer} />
    </SalesDialog>
  );
}

/** Every sponsor of a programme on one ladder, highest rank first, with the money above it. */
export function useDeals(url: string) {
  const [found, setFound] = useState<Deals | null>(null), [error, setError] = useState("");
  const load = useCallback(() => apiClient.get<Deals>(`${url}/deals`).then(({ data }) => { setFound(data); setError(""); return data; }).catch((cause) => { setError(message(cause)); return null; }), [url]);
  useEffect(() => { void load(); }, [load]);
  return { found, error, load };
}
export function Ladder({ data, url, found, error, load }: { data: Programme; url: string } & ReturnType<typeof useDeals>) {
  const [open, setOpen] = useState<string | null>(null), [form, setForm] = useState<Deal | "new" | null>(null);
  if (!found) return error ? <Note bad text={error} /> : <Waiting label="Loading sponsors" />;
  const { money, ranks } = found;
  // The main sponsor can be the bank too. Its bank logo is used wherever no other was uploaded.
  const deals = found.deals.map((d) => (d.logo || d.provider ? d : { ...d, provider: data.sponsors.find((s) => s.provider && sameWords(s.name, d.name))?.provider ?? null }));
  const shown = deals.find((d) => d.ref === open), done = () => { setForm(null); void load(); };
  return (
    <section className={css.ladder}>
      <header><p><b>{money.promised ? tsh(money.promised) : "No money agreed yet"}</b>{money.promised ? "promised by signed sponsors" : "Add what each sponsor pays"}{money.talking ? `, ${tsh(money.talking)} more in talks` : ""}{money.goods ? `. Goods worth ${tsh(money.goods)}, not counted as money` : ""}</p><button type="button" className={pay.go} onClick={() => setForm("new")}><Plus aria-hidden />Add a sponsor</button></header>
      {money.promised ? <MoneyBar {...money} /> : null}
      <ol className={css.podium}>
        {([...RANKS, "SUPPORTER"] as Rank[]).map((rank) => { const mine = deals.filter((d) => d.rank === rank); return (
          <li key={rank} data-rank={rank}>
            <div>{mine.length ? mine.map((d) => { const talking = !d.signedOn, off = Boolean(d.ended); return (
              <button key={d.ref} type="button" data-state={off ? "off" : talking ? "talking" : undefined} onClick={() => setOpen(d.ref)}>
                <span><Face name={d.name} logo={d.logo} provider={d.provider} /><b>{d.name}</b></span>
                {d.cash ? <span className={css.parts} aria-hidden>{(d.steps.length ? d.steps : [{ ref: "all", amount: 1, receivedOn: null, late: false }]).map((s) => <i key={s.ref} data-state={s.receivedOn ? "in" : s.late ? "late" : undefined} style={{ flexGrow: s.amount }} />)}</span> : null}
                <small data-warm={!off && (d.late || d.rival || talking) ? "" : undefined}>{off ? `Left, paid ${tsh(d.received)}` : d.late ? `${tsh(d.late)} late` : d.rival ? `${talking ? "Not signed yet, works" : "Works"} against ${d.rival}` : talking ? `Not signed yet${d.cash ? `, ${tsh(d.cash)}` : ""}` : d.cash ? (d.received >= d.cash ? `All ${tsh(d.cash)} paid` : `${tsh(d.received)} of ${tsh(d.cash)}`) : d.goodsWhat ?? "Signed"}</small>
              </button>
            ); }) : <button type="button" data-open="" onClick={() => setForm("new")} aria-label={`Add a ${RANK[rank].label} sponsor`}><Plus aria-hidden />Open place</button>}</div>
            <section><p><Award aria-hidden /><b>{RANK[rank].label}</b></p><strong>{rank === "SUPPORTER" ? "Any amount, or goods" : <>{tsh(ranks[rank])}<em> or more</em></>}</strong><small>{RANK[rank].gets}</small></section>
          </li>
        ); })}
      </ol>
      {shown && !form ? <DealPopup key={shown.ref} deal={shown} url={url} ranks={ranks} onEdit={() => setForm(shown)} onClose={() => setOpen(null)} onChanged={async (close) => { if (close) setOpen(null); await load(); }} /> : null}
      {form ? <DealForm data={data} url={url} ranks={ranks} role={form === "new" ? null : form.role} partner={form !== "new" && form.role ? form.name : undefined} deal={form === "new" ? null : form} onClose={() => setForm(null)} onDone={done} /> : null}
    </section>
  );
}
