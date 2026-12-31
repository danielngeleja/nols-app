"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BedDouble, FileText, HandCoins, HandHeart, HeartHandshake, Loader2, ShieldCheck, Ticket, Undo2, Upload, type LucideIcon } from "lucide-react";
import DatePickerField from "@/components/DatePickerField";
import { Note, Waiting } from "@/components/admin/sales/SalesCard";
import SalesDialog, { dialogField, dialogLabel, dialogPrimary } from "@/components/sales/SalesDialog";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import apiClient from "@/lib/apiClient";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import type { CommunityData, Gift, Pot } from "./deals";
import { eatDay, inWords, n, tsh } from "./model";
import shared from "./programmes.module.css";
import css from "./community.module.css";

const message = (cause: any) => cause?.response?.data?.error || "That did not work. Please try again.";
const today = () => eatDay(new Date().toISOString());
const Alert = ({ text }: { text: string }) => (text ? <p role="alert" className="m-0 mb-3 rounded-md bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{text}</p> : null);

/** Money that left, written down with its receipt. Nothing is sent from here. */
function Give({ url, source, pot, onClose, onDone }: { url: string; source: Gift["source"]; pot: Pot; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ organisation: "", purpose: "", amount: Math.floor(pot.left), givenOn: today(), reference: "" }), [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), layer = useRef<HTMLDivElement>(null), { keep } = useFinanceRetry();
  const put = (part: Partial<typeof form>) => setForm((now) => ({ ...now, ...part })), over = form.amount > pot.left;
  const send = async () => {
    setBusy(true); setError("");
    const body = new FormData(); body.append("source", source); for (const [key, value] of Object.entries(form)) body.append(key, String(value).trim()); body.append("file", file!);
    try { await apiClient.post(`${url}/community/gifts`, body); onDone(); } catch (cause) { if (!keep(cause, () => void send())) setError(message(cause)); setBusy(false); }
  };
  const field = (label: string, key: "organisation" | "purpose" | "reference", hint: string, most: number) => <label className={dialogLabel}>{label}<input data-field-focus="" value={form[key]} maxLength={most} placeholder={hint} autoComplete="off" onChange={(e) => put({ [key]: e.target.value })} className={`${dialogField} h-10`} /></label>;
  return (
    <SalesDialog title="Money was given" note={`${tsh(pot.left)} is ready to give`} onClose={onClose}
      footer={<button type="button" className={dialogPrimary} disabled={busy || !file || over || !form.amount || [form.organisation, form.purpose].some((t) => t.trim().length < 3) || form.reference.trim().length < 4} onClick={() => void send()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}Record it</button>}>
      <Alert text={error} />
      <div className="grid gap-4">
        {field("Given to", "organisation", "A named organisation", 120)}{field("What for", "purpose", "Guests read this", 160)}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={dialogLabel}>Amount in shillings<input data-field-focus="" inputMode="numeric" value={form.amount ? n(form.amount) : ""} onChange={(e) => put({ amount: Number(e.target.value.replace(/\D/g, "").slice(0, 12)) })} className={`${dialogField} h-12`} />{over ? <small className="mt-1 block font-semibold text-[#8a4526]">More than is ready</small> : null}</label>
          <div className={dialogLabel}>Given on<DatePickerField label="Given on" placeholder="Choose the day" value={form.givenOn} onChangeAction={(day) => put({ givenOn: day.slice(0, 10) })} max={today()} allowPast twoMonths={false} squared strongBorder widthClassName="w-full mt-1.5" portalContainerRef={layer} /></div>
        </div>
        {field("Bank reference", "reference", "As the bank shows it", 100)}
      </div>
      <label className={shared.file} data-has={file ? "" : undefined}><input type="file" accept="application/pdf" onChange={(e) => { const picked = e.target.files?.[0]; if (picked) { if (picked.type !== "application/pdf" || picked.size > 10_485_760) setError("Attach the receipt as one PDF, up to 10 MB."); else { setFile(picked); setError(""); } } e.target.value = ""; }} />{file ? <FileText aria-hidden /> : <Upload aria-hidden />}<span><b>{file?.name ?? "Add their receipt"}</b><small>PDF, up to 10 MB. Kept private</small></span></label>
      <div ref={layer} />
    </SalesDialog>
  );
}

function Undo({ url, gift, onClose, onDone }: { url: string; gift: Gift; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), { keep } = useFinanceRetry();
  const send = async () => { setBusy(true); setError(""); try { await apiClient.post(`${url}/community/gifts/${gift.ref}/undo`, { reason: reason.trim() }); onDone(); } catch (cause) { if (!keep(cause, () => void send())) setError(message(cause)); setBusy(false); } };
  return (
    <SalesDialog title={`Take back ${tsh(gift.amount)}?`} note={gift.organisation} onClose={onClose} footer={<button type="button" className={dialogPrimary} disabled={busy || reason.trim().length < 5} onClick={() => void send()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}Take it back</button>}>
      <Alert text={error} /><p className="m-0 mb-4 text-sm leading-6 text-neutral-700">Use this when it was recorded by mistake. Guests stop seeing it, and the money is ready to give again.</p>
      <label className={dialogLabel}>Reason<input data-field-focus="" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={`${dialogField} h-10`} /></label>
    </SalesDialog>
  );
}

const GOES = { EVENT: "Goes to the event", CAUSE: "Goes to the good cause, whole", NOLSAF: "" };
/** What NoLSAF earned, the part of it that goes to the community, and where it went. */
export default function Community({ url }: { url: string }) {
  const [data, setData] = useState<CommunityData | null>(null), [error, setError] = useState(""), [giving, setGiving] = useState<Gift["source"] | null>(null), [undoing, setUndoing] = useState<Gift | null>(null), { keep } = useFinanceRetry();
  const load = useCallback(() => apiClient.get<CommunityData>(`${url}/community`).then(({ data: found }) => { setData(found); setError(""); }).catch((cause) => setError(message(cause))), [url]);
  useEffect(() => { void load(); }, [load]);
  if (!data) return error ? <Note bad text={error} /> : <Waiting label="Loading the community's share" />;
  const { income, share, cause, percent, goesTo, gifts } = data, given = share.given + (cause?.given ?? 0), due = share.due + (cause?.due ?? 0), left = share.left + (cause?.left ?? 0);
  const lines: Array<[LucideIcon, string, number, string, boolean]> = [
    [HandCoins, "Sponsors", income.sponsors, "Received, without VAT", true], [ShieldCheck, "Commission", income.commission, "From event stays", true],
    [HandHeart, "Owners give", income.owners, goesTo.contribution === "NOLSAF" ? "Goes to NoLSAF" : GOES[goesTo.contribution], goesTo.contribution === "NOLSAF"], [Ticket, "Entries", income.entries, goesTo.entries === "NOLSAF" ? "NoLSAF organises it" : "Belong to the organiser", goesTo.entries === "NOLSAF"],
  ];
  const receipt = async (gift: Gift) => { try { const link = (await apiClient.get<{ url: string }>(`${url}/community/gifts/${gift.ref}/receipt`)).data.url; if (/^https:\/\//.test(link)) window.open(link, "_blank", "noopener,noreferrer"); } catch (problem) { if (!keep(problem, () => void receipt(gift))) setError(message(problem)); } };
  const done = () => { setGiving(null); setUndoing(null); void load(); };
  return (
    <div className={css.sheet}>
      <Note bad text={error} onClose={() => setError("")} />
      <div className={css.flow}>
        <ul>{lines.map(([Icon, name, amount, note, counts]) => <li key={name} data-out={!counts || undefined}><i aria-hidden><Icon /></i><span><b>{name}</b><small>{note}</small></span><strong>{counts ? tsh(amount) : "Not counted"}</strong></li>)}</ul>
        <div className={css.mid} aria-label={`${percent} percent of ${tsh(income.total)}`}><b>{percent}%</b><small>of {tsh(income.total)}</small></div>
        <section>
          <i aria-hidden><HeartHandshake /></i><p>For the community<b>{tsh(due)}</b></p>
          <div aria-hidden><i style={{ flexGrow: given }} /><i data-left="" style={{ flexGrow: left }} /></div>
          <p className={css.key}><span data-kind="in">{tsh(given)} given</span><span>{tsh(left)} to give</span></p>
          {cause ? <small>{tsh(cause.due)} of this is what owners gave to the good cause. It goes there whole.</small> : null}
          <div className={css.acts}>{share.left >= 1 ? <button type="button" className={pay.go} onClick={() => setGiving("SHARE")}><HeartHandshake aria-hidden />Money was given</button> : null}{cause && cause.left >= 1 ? <button type="button" className={pay.ghost} onClick={() => setGiving("CAUSE")}><BedDouble aria-hidden />Owners&apos; part was given</button> : null}</div>
        </section>
      </div>
      <section className={css.gifts}>
        <h2>Where it went</h2>
        {gifts.length ? <table className={shared.table}><thead><tr><th>Given to</th><th>From</th><th>Day</th><th>Bank reference</th><th>Amount</th></tr></thead>
          <tbody>{gifts.map((g) => <tr key={g.ref}><td><b>{g.organisation}</b><small>{g.purpose}</small></td><td>{g.source === "CAUSE" ? "Owners" : "NoLSAF"}</td><td className={shared.num}>{inWords(g.givenOn)}</td><td>{g.reference}</td><td data-answer=""><b>{tsh(g.amount)}</b><span className={css.row}>{g.hasFile ? <button type="button" className={css.link} onClick={() => void receipt(g)}><FileText aria-hidden />Receipt</button> : null}<button type="button" className={css.link} data-bad="" onClick={() => setUndoing(g)}><Undo2 aria-hidden />Mistake</button></span></td></tr>)}</tbody></table>
          : <p className={shared.empty}>{data.told ? `Nothing given yet. Guests read on the event page that ${percent}% goes to the community.` : "Nothing given yet. Guests read the percent once tickets open."}</p>}
      </section>
      {giving ? <Give url={url} source={giving} pot={giving === "CAUSE" ? cause! : share} onClose={() => setGiving(null)} onDone={done} /> : null}
      {undoing ? <Undo url={url} gift={undoing} onClose={() => setUndoing(null)} onDone={done} /> : null}
    </div>
  );
}
