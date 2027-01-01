"use client";

// Recoveries: the owner's share of a refund or chargeback on a stay they were
// already paid for. It comes out of their next payouts; after 7 business days
// they are asked to repay. Refunds arrive by themselves, chargebacks are
// recorded here from the provider's notice (docs/OWNER_PAYOUT_WITHDRAWAL_PLAN.md).

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2, RotateCcw, ShieldCheck } from "lucide-react";
import DeskHeader, { DeskNext, DeskTabs } from "@/components/admin/DeskHeader";
import apiClient from "@/lib/apiClient";
import DisbursementModal from "../_components/DisbursementModal";
import { ListState, Reason, Said } from "../_components/DeskBits";
import { count, eatDate, initials, money, tidyName, whatWentWrong } from "../_components/payoutWords";
import css from "../_components/desk.module.css";

type Status = "OPEN" | "RECOVERED" | "WAIVED";
type Debt = { id: number; ownerName: string | null; bookingReference: string; kind: "REFUND" | "CHARGEBACK"; reference: string; guestAmount: string; amount: string; recoveredAmount: string; outstanding: number; status: Status; dueAt: string; repayRequestedAt: string | null; closedAt: string | null; note: string | null; createdAt: string };
type Totals = { counts: Partial<Record<Status, number>>; owed: number; recovered: number; overdue: number };
const NAME: Record<Status, string> = { OPEN: "Being recovered", RECOVERED: "Recovered", WAIVED: "Forgiven" };
const EMPTY: Record<Status, string> = { OPEN: "No owner owes anything.", RECOVERED: "Nothing has been fully recovered yet.", WAIVED: "Nothing has been forgiven." };
const BLANK = { bookingReference: "", amount: "", providerReference: "", note: "" };
const late = (debt: Debt) => debt.status === "OPEN" && new Date(debt.dueAt).getTime() < Date.now();
const share = (part: number, whole: number) => whole > 0 ? Math.min(100, (part / whole) * 100) : 0;

export default function RecoveriesPage() {
  const [status, setStatus] = useState<Status>("OPEN"), [rows, setRows] = useState<Debt[]>([]), [totals, setTotals] = useState<Totals | null>(null);
  const [loading, setLoading] = useState(true), [cause, setCause] = useState<unknown>(null), [said, setSaid] = useState("");
  const [open, setOpen] = useState<Debt | null>(null), [forgiving, setForgiving] = useState(false), [note, setNote] = useState("");
  const [form, setForm] = useState<typeof BLANK | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try { const { data } = await apiClient.get("/api/admin/disbursements/recoveries", { params: { status } }); setRows(data?.recoveries ?? []); setTotals(data?.totals ?? null); setCause(null); }
    catch (error) { setRows([]); setCause(error); } finally { setLoading(false); }
  }, [status]);
  useEffect(() => { void load(); }, [load]);
  const pick = (next: Status) => { if (next !== status) { setRows([]); setStatus(next); } };
  const show = (debt: Debt) => { setOpen(debt); setForgiving(false); setNote(""); setProblem(""); setSaid(""); };

  const record = async () => {
    if (!form) return;
    setBusy(true); setProblem("");
    try {
      const { data } = await apiClient.post("/api/admin/disbursements/recoveries/chargeback", { bookingReference: form.bookingReference.trim(), amount: Number(form.amount), providerReference: form.providerReference.trim(), note: form.note.trim() || undefined });
      setSaid(`Recorded. ${data?.recovery?.amount ? money(Number(data.recovery.amount)) : "The owner's share"} comes out of the owner's next payouts, and they have been told.`);
      setForm(null);
      if (status === "OPEN") await load(); else pick("OPEN");
    } catch (error) { setProblem(whatWentWrong(error, "The chargeback could not be recorded.")); } finally { setBusy(false); }
  };
  const forgive = async () => {
    if (!open) return;
    setBusy(true); setProblem("");
    try {
      await apiClient.post(`/api/admin/disbursements/recoveries/${open.id}/waive`, { note: note.trim() });
      setSaid(`${money(open.outstanding)} is forgiven. Nothing more is taken from ${open.ownerName ? tidyName(open.ownerName) : "the owner"} for it.`);
      setOpen(null);
      await load();
    } catch (error) { setProblem(whatWentWrong(error, "The debt could not be forgiven.")); } finally { setBusy(false); }
  };

  const left = totals ? totals.owed - totals.recovered : 0, change = (part: Partial<typeof BLANK>) => setForm((now) => now && { ...now, ...part });
  const ready = Boolean(form) && form!.bookingReference.trim().length >= 3 && Number(form!.amount) > 0 && form!.providerReference.trim().length >= 3;
  return (
    <div className={css.desk}>
      <DeskHeader title="Recoveries" busy={loading} onRefresh={() => void load()} links={[{ href: "/admin/disbursements/owner-payouts", label: "Owner payouts" }]}
        scene={<div className={css.sum} data-calm={totals && left <= 0 || undefined}>
          {!totals ? <p>{cause ? "Not read yet" : "Reading what is owed"}</p> : left > 0 ? <><p><b>{money(left)}</b>still to come back from {count(totals.counts.OPEN ?? 0, "stay", "stays")}</p><div className={css.meter} role="img" aria-label={`${money(totals.recovered)} of ${money(totals.owed)} recovered`}><i style={{ width: `${share(totals.recovered, totals.owed)}%` }} /></div><p>{money(totals.recovered)} already taken from payouts</p></> : <p><ShieldCheck aria-hidden />No owner owes anything.</p>}
        </div>}
        foot={<>
          <DeskTabs label="Which debts" tabs={(Object.keys(NAME) as Status[]).map((key) => ({ name: NAME[key], count: totals ? String(totals.counts[key] ?? 0) : "...", on: status === key, onPick: () => pick(key) }))} />
          {totals?.overdue ? <p data-need style={{ marginLeft: "auto" }}>{count(totals.overdue, "owner is", "owners are")} past 7 business days and asked to repay.</p> : null}
          <span style={totals?.overdue ? undefined : { marginLeft: "auto" }}><DeskNext onPick={() => { setForm(BLANK); setProblem(""); setSaid(""); }}>Record a chargeback</DeskNext></span>
        </>} />

      {said ? <Said onClose={() => setSaid("")}>{said}</Said> : null}

      <section className={css.list} aria-busy={loading}>
        {!rows.length ? <ListState what="recoveries" cause={cause} loading={loading} empty={EMPTY[status]} onRetry={load} /> : (
          <div className={css.scroll}>
            <table>
              <thead><tr><th>Owner</th><th>Because of</th><th>Recovered</th><th className={css.right}>{status === "OPEN" ? "Still owed" : "Owner's share"}</th><th>{status === "OPEN" ? "Due" : "Closed"}</th><th><span className="sr-only">Next step</span></th></tr></thead>
              <tbody>
                {rows.map((debt) => (
                  <tr key={debt.id} onClick={() => show(debt)}>
                    <td><div className={css.who}><i aria-hidden>{initials(debt.ownerName ?? "Owner")}</i><span><strong>{debt.ownerName ?? "Owner"}</strong><small>Since {eatDate(debt.createdAt)}</small></span></div></td>
                    <td>{debt.kind === "CHARGEBACK" ? "Card chargeback" : "Guest refund"}<small>Guest got back {money(Number(debt.guestAmount))}</small></td>
                    <td><div className={css.meter} style={{ width: 130, margin: 0 }} aria-hidden><i style={{ width: `${share(Number(debt.recoveredAmount), Number(debt.amount))}%` }} /></div><small>{money(Number(debt.recoveredAmount))} of {money(Number(debt.amount))}</small></td>
                    <td className={css.right}><b>{money(debt.status === "OPEN" ? debt.outstanding : Number(debt.amount))}</b></td>
                    <td><span className={css.where} data-tone={late(debt) ? "bad" : debt.status === "RECOVERED" ? "paid" : undefined}>{debt.status === "OPEN" ? eatDate(debt.dueAt) : debt.closedAt ? eatDate(debt.closedAt) : "Closed"}</span>{late(debt) ? <small>{debt.repayRequestedAt ? "Asked to repay" : "Late"}</small> : null}</td>
                    <td className={css.right}><button type="button" className={css.step} onClick={(event) => { event.stopPropagation(); show(debt); }}>Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {open ? (
        <DisbursementModal title={open.ownerName ?? "Owner"} subtitle={open.kind === "CHARGEBACK" ? `Card chargeback ${open.reference.replace(/^cb:/, "")}` : "Guest refund"} icon={<b>{initials(open.ownerName ?? "Owner")}</b>} onClose={() => setOpen(null)} locked={busy}
          footer={open.status === "OPEN" ? <div className={css.row}>{problem ? <p role="alert" className={css.wrong}>{problem}</p> : null}{forgiving ? <button type="button" className={css.main} disabled={busy || note.trim().length < 5} onClick={() => void forgive()}>{busy ? <Loader2 className={css.turn} aria-hidden /> : null}Forgive {money(open.outstanding)}</button> : <button type="button" className={css.quiet} onClick={() => setForgiving(true)}>Forgive this debt</button>}</div> : undefined}>
          <div className={`${css.record} ${css.form}`}>
            <div className={css.sum}><p><b>{money(open.status === "OPEN" ? open.outstanding : Number(open.amount))}</b>{open.status === "OPEN" ? "still owed" : NAME[open.status].toLowerCase()}</p><div className={css.meter} aria-hidden><i style={{ width: `${share(Number(open.recoveredAmount), Number(open.amount))}%` }} /></div><p>{money(Number(open.recoveredAmount))} of {money(Number(open.amount))} taken from payouts</p></div>
            <p>The guest got back {money(Number(open.guestAmount))}. Only the owner&apos;s share is recovered.{open.status === "OPEN" ? ` Due ${eatDate(open.dueAt)}.` : open.closedAt ? ` Closed ${eatDate(open.closedAt)}.` : ""}</p>
            {open.note ? <p>{open.note}</p> : null}
            <p><Link className={css.link} href={`/admin/bookings/${encodeURIComponent(open.bookingReference)}`}>Open the booking<ArrowRight aria-hidden /></Link></p>
            {forgiving ? <Reason label="Why it is forgiven" value={note} min={5} max={500} busy={busy} hint="NoLSAF carries this loss, so say who agreed to it" onChange={setNote} /> : null}
          </div>
        </DisbursementModal>
      ) : null}

      {form ? (
        <DisbursementModal title="Record a chargeback" subtitle="From the card provider's notice" icon={<RotateCcw className="h-5 w-5" />} onClose={() => setForm(null)} locked={busy}
          footer={<div className={css.row}>{problem ? <p role="alert" className={css.wrong}>{problem}</p> : null}<button type="button" className={css.main} disabled={!ready || busy} onClick={() => void record()}>{busy ? <Loader2 className={css.turn} aria-hidden /> : null}Record it<ArrowRight aria-hidden /></button></div>}>
          <div className={css.form}>
            <label><span>Booking</span><input value={form.bookingReference} maxLength={80} disabled={busy} placeholder="Reference from the booking page" onChange={(event) => change({ bookingReference: event.target.value })} /></label>
            <label><span>Amount the bank took back, in TSh</span><input inputMode="decimal" value={form.amount} disabled={busy} onChange={(event) => change({ amount: event.target.value.replace(/[^\d.]/g, "") })} />{Number(form.amount) > 0 ? <small>{money(Number(form.amount))}</small> : null}</label>
            <label><span>Number on the notice</span><input value={form.providerReference} maxLength={100} disabled={busy} onChange={(event) => change({ providerReference: event.target.value })} /></label>
            <label><span>Note, if any</span><input value={form.note} maxLength={400} disabled={busy} onChange={(event) => change({ note: event.target.value })} /></label>
            <p className={css.faint}>The owner pays back their share only, never more than they were paid for the stay.</p>
          </div>
        </DisbursementModal>
      ) : null}
    </div>
  );
}
