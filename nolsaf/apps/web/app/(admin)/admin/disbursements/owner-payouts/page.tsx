"use client";

// Owner payouts: every stay's payout from check-in to paid, in the words owners
// see (docs/OWNER_PAYOUT_WITHDRAWAL_PLAN.md). Holds clear in Cancellations and
// Security review; money moves through the queue and batches. An admin acts here
// only on a locked code or a withdrawal that stopped before it reached the queue.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CircleCheck, Hourglass, KeyRound, Loader2, Lock, Search, Send, ShieldAlert, Wallet, X, Zap } from "lucide-react";
import DeskHeader, { DeskNext, DeskTabs, type FlowStop } from "@/components/admin/DeskHeader";
import apiClient from "@/lib/apiClient";
import DisbursementModal from "../_components/DisbursementModal";
import { ListState, Reason, Said, Why } from "../_components/DeskBits";
import { count, eatDate, eatTime, initials, money, shortMoney, statusName, whatWentWrong } from "../_components/payoutWords";
import css from "../_components/desk.module.css";

type Stage = "UNLOCKING" | "WAITING" | "ON_HOLD" | "READY" | "PROCESSING" | "SENDING" | "UNDER_REVIEW" | "PAID" | "SETTLED" | "CANCELLED";
type Payout = {
  id: number; status: string; ownerId: number; withdrawalOtpLockedAt: string | null; stage: Stage; handoffStatus: string | null; handoffAttempts: number | null; handoffError: string | null;
  handoffPayoutAccountId: number | null; handoffPlannedDeduction: string | number | null; ownerName: string | null; propertyTitle: string | null; guestName: string | null; checkIn: string; checkOut: string;
  bookingReference: string; claimNumber: string | null; amount: string | number | null; partialPaidAmount: number; partialInProgressAmount: number; recoveryDeducted: number; rule: string; releaseAt: string;
  availableAt: string | null; reason: string | null; lane: "AUTO" | "MANUAL" | "OFFSET" | null; releasedAt: string | null; paidAt: string | null;
};
type Stopped = {
  id: number; userId: number; ownerName: string | null; totalAmount: number | string; destinationMasked: string; handoffAttempts: number; createdAt: string;
  allocations: Array<{ releaseId: number; invoiceId: number; invoiceNumber: string | null; grossAmount: string | number; recoveryDeduction: string | number; recoveredOnInvoice: number }>;
  transfers: Array<{ id: number; status: string; amount: string | number; externalReferenceId: string; pgReferenceId: string | null }>;
};
type View = "active" | "unlocking" | "ready" | "moving" | "done" | "hold" | "you";
type Work = { kind: "unlock"; payout: Payout } | { kind: "claim"; payout: Payout } | { kind: "amount"; stopped: Stopped };

const NAME: Record<Stage, string> = { UNLOCKING: "Unlocking", WAITING: "Waiting", ON_HOLD: "On hold", READY: "Ready", PROCESSING: "Being processed", SENDING: "Being sent", UNDER_REVIEW: "Under review", PAID: "Paid", SETTLED: "Settled", CANCELLED: "Cancelled" };
const STAGES: Record<Exclude<View, "you">, Stage[]> = {
  active: ["UNLOCKING", "WAITING", "ON_HOLD", "READY", "PROCESSING", "SENDING", "UNDER_REVIEW"], unlocking: ["UNLOCKING", "WAITING"], ready: ["READY"], moving: ["PROCESSING", "SENDING", "UNDER_REVIEW"], done: ["PAID", "SETTLED", "CANCELLED"], hold: ["ON_HOLD"],
};
const EMPTY: Record<View, string> = { active: "No stay is waiting to be paid.", unlocking: "Nothing is unlocking.", ready: "Nothing waits for an owner to withdraw.", moving: "Nothing is being sent.", done: "Nothing has finished yet.", hold: "Nothing is on hold.", you: "Nothing waits on you." };
const when = (iso: string | null) => iso ? `${eatDate(iso)}, ${eatTime(iso)}` : "";
const stuck = (p: Payout) => p.status === "WITHDRAWING" && (p.handoffStatus === "REVIEW_REQUIRED" || !p.handoffStatus);
const said = (p: Payout): string => {
  switch (p.stage) {
    case "UNLOCKING": return p.rule === "CHECKIN_CONFIRMED" ? `Being checked since ${when(p.releaseAt)}` : `Unlocks ${when(p.releaseAt)}`;
    case "READY": return `The owner can withdraw since ${when(p.availableAt ?? p.releaseAt)}`;
    case "PROCESSING": return "The owner confirmed it";
    case "SENDING": return "In the queue, not yet confirmed by AzamPay";
    case "UNDER_REVIEW": return p.reason ?? "In the admin queue";
    case "PAID": return when(p.paidAt ?? p.releasedAt);
    case "SETTLED": return "Used in full to recover an earlier refund";
    default: return p.reason ?? "No reason was recorded";
  }
};

export default function AdminOwnerPayoutsPage() {
  const [payouts, setPayouts] = useState<Payout[]>([]), [stopped, setStopped] = useState<Stopped[]>([]), [on, setOn] = useState(true);
  const [loading, setLoading] = useState(true), [read, setRead] = useState(false), [cause, setCause] = useState<unknown>(null);
  const [view, setView] = useState<View>("active"), [query, setQuery] = useState(""), [done, setDone] = useState("");
  const [work, setWork] = useState<Work | null>(null), [note, setNote] = useState(""), [via, setVia] = useState("PHONE"), [caseRef, setCaseRef] = useState(""), [busy, setBusy] = useState(false), [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [main, amounts] = await Promise.all([apiClient.get("/api/admin/disbursements/owner-payouts"), apiClient.get("/api/admin/disbursements/owner-payouts/amount-withdrawals/review")]);
      setOn(Boolean(main.data?.enabled)); setPayouts(main.data?.payouts ?? []); setStopped(amounts.data?.reviews ?? []); setCause(null); setRead(true);
    } catch (error) { setCause(error); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const start = (next: Work) => { setWork(next); setNote(""); setCaseRef(""); setVia("PHONE"); setProblem(""); setDone(""); };
  const finish = async (path: string, body: Record<string, unknown>, message: string) => {
    setBusy(true); setProblem("");
    try { await apiClient.post(`/api/admin/disbursements/owner-payouts/${path}`, body); setWork(null); setDone(message); await load(); }
    catch (error) { setProblem(whatWentWrong(error, "It could not be done.")); } finally { setBusy(false); }
  };
  const resolve = (action: "RETRY" | "RESET") => work?.kind === "amount"
    ? finish(`amount-withdrawals/${work.stopped.id}/handoff/resolve`, { action, note: note.trim() }, action === "RETRY" ? "The withdrawal is on its way to the queue again." : "The balance is back with the owner, who needs a new code.")
    : work?.kind === "claim" ? finish(`${work.payout.id}/withdrawal-handoff/resolve`, { action, note: note.trim() }, action === "RETRY" ? "The withdrawal is on its way to the queue again." : "The owner can withdraw again with a new code.") : undefined;

  const yours = payouts.filter((p) => p.withdrawalOtpLockedAt || stuck(p)), at = (key: Exclude<View, "you">) => payouts.filter((p) => STAGES[key].includes(p.stage));
  const sum = (rows: Payout[]) => rows.reduce((total, p) => total + (Number(p.amount) || 0), 0), waiting = yours.length + stopped.length, pick = (key: View) => setView((now) => now === key ? "active" : key);
  const q = query.trim().toLowerCase(), shown = (view === "you" ? yours : at(view)).filter((p) => !q || [p.ownerName, p.propertyTitle, p.guestName, p.claimNumber].some((value) => String(value ?? "").toLowerCase().includes(q)));
  const line = ([["unlocking", "Unlocking", Hourglass, "none unlocking"], ["ready", "Ready to withdraw", Wallet, "none waiting"], ["moving", "On the way", Send, "none on the way"], ["done", "Finished", CircleCheck, "none yet"]] as const).map(([key, name, Icon, empty]) => ({ key, name, Icon, empty, n: at(key).length, amount: sum(at(key)) }));
  const top = Math.max(1, ...line.map((stop) => stop.amount));
  const flow: FlowStop[] = line.map(({ key, name, Icon, empty, n, amount }) => ({ name, Icon, value: read ? String(n) : cause ? "?" : "...", detail: n ? shortMoney(amount) : empty, level: amount ? 0.18 + 0.82 * Math.sqrt(amount / top) : 0.04, on: view === key, onPick: () => pick(key) }));
  const holds = at("hold");

  return (
    <div className={css.desk}>
      <DeskHeader title="Owner payouts" busy={loading} onRefresh={() => void load()} links={[{ href: "/admin/management/settings#autopayouts", label: "Automatic payouts" }, { href: "/admin/disbursements/recoveries", label: "Recoveries" }]}
        flow={on ? flow : undefined}
        scene={on ? undefined : <div className={css.sum} data-calm><p><Lock aria-hidden />The payout date lock is off, so owners claim the earlier way. PAYOUT_RELEASE_ENABLED switches it on.</p></div>}
        foot={on ? <>
          <DeskTabs label="Needs attention" tabs={[{ name: "On hold", count: read ? String(holds.length) : "...", need: holds.length > 0, on: view === "hold", onPick: () => pick("hold") }, { name: "Need you", count: read ? String(waiting) : "...", need: waiting > 0, on: view === "you", onPick: () => pick("you") }]} />
          {read ? <p style={{ marginLeft: "auto" }} data-need={waiting > 0 || undefined}>{waiting ? `${count(waiting, "withdrawal waits", "withdrawals wait")} for you.` : holds.length ? `${money(sum(holds))} is on hold.` : "Everything is moving."}</p> : null}
          {waiting && view !== "you" ? <span><DeskNext onPick={() => setView("you")}>Show</DeskNext></span> : null}
        </> : undefined} />

      {done ? <Said onClose={() => setDone("")}>{done}</Said> : null}
      {cause && read ? <Why>These are the last figures. The page could not be read again.</Why> : null}

      {stopped.length ? (
        <section className={css.list}>
          <div className={css.tools}><h2>Stopped before the queue</h2><p>The money stays reserved until you send it on or give it back.</p></div>
          <div className={css.scroll}>
            <table>
              <thead><tr><th>Owner</th><th>Account</th><th>Asked</th><th>Tries</th><th className={css.right}>Amount</th><th><span className="sr-only">Next step</span></th></tr></thead>
              <tbody>{stopped.map((row) => (
                <tr key={row.id} onClick={() => start({ kind: "amount", stopped: row })}>
                  <td><div className={css.who}><i aria-hidden>{initials(row.ownerName ?? "Owner")}</i><span><strong>{row.ownerName ?? "Owner"}</strong></span></div></td>
                  <td>{row.destinationMasked}</td><td>{eatDate(row.createdAt)}<small>{eatTime(row.createdAt)}</small></td><td>{row.handoffAttempts}</td><td className={css.right}><b>{money(Number(row.totalAmount))}</b></td>
                  <td className={css.right}><button type="button" className={css.step} data-main onClick={(event) => { event.stopPropagation(); start({ kind: "amount", stopped: row }); }}>Review</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      ) : null}

      {on ? (
        <section className={css.list} aria-busy={loading}>
          <div className={css.tools}>
            <label className={css.search}><Search aria-hidden /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Owner, property, guest or claim" aria-label="Search owner payouts" />{query ? <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X aria-hidden /></button> : null}</label>
            {view !== "active" || query ? <button type="button" className={css.quiet} onClick={() => { setView("active"); setQuery(""); }}>Show all active</button> : null}
          </div>
          {!shown.length ? <ListState what="owner payouts" cause={read ? null : cause} loading={loading && !read} empty={q ? "No payout matches." : view === "you" && stopped.length ? "Nothing else waits on you." : EMPTY[view]} onRetry={load} /> : (
            <div className={css.scroll}>
              <table>
                <thead><tr><th>Owner</th><th>Stay</th><th>Where it is</th><th className={css.right}>Amount</th><th><span className="sr-only">Next step</span></th></tr></thead>
                <tbody>
                  {shown.map((p) => {
                    const href = `/admin/bookings/${encodeURIComponent(p.bookingReference)}`;
                    return (
                      <tr key={p.id} data-still>
                        <td><div className={css.who}><i aria-hidden>{initials(p.ownerName ?? "Owner")}</i><span><strong>{p.ownerName ?? "Owner"}</strong><small>{p.claimNumber ?? "No claim yet"}</small></span></div></td>
                        <td>{p.propertyTitle ?? "Property"}<small>{p.guestName ? `${p.guestName}, ` : ""}{eatDate(p.checkIn)} to {eatDate(p.checkOut)}</small></td>
                        <td className={css.wrap}><span className={css.where} data-tone={["ON_HOLD", "CANCELLED"].includes(p.stage) || stuck(p) ? "bad" : p.stage === "PAID" ? "paid" : undefined}>{NAME[p.stage]}{p.lane === "AUTO" ? <Zap aria-label="Automatic" /> : null}</span><small>{said(p)}</small></td>
                        <td className={css.right}><b>{money(Number(p.amount ?? 0))}</b>{p.partialPaidAmount > 0 ? <small>{money(p.partialPaidAmount)} already paid</small> : null}{p.partialInProgressAmount > 0 ? <small>{money(p.partialInProgressAmount)} on the way</small> : null}{p.recoveryDeducted > 0 ? <small>less {money(p.recoveryDeducted)} recovered</small> : null}</td>
                        <td className={css.right}><span className={css.steps}>
                          {p.withdrawalOtpLockedAt ? <button type="button" className={css.step} data-main onClick={() => start({ kind: "unlock", payout: p })}>Unlock code</button> : null}
                          {stuck(p) ? <button type="button" className={css.step} data-main onClick={() => start({ kind: "claim", payout: p })}>Reconcile</button> : null}
                          <Link className={css.step} href={href}>Booking</Link>
                        </span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {shown.length ? <div className={css.pager}><span>{count(shown.length, "stay", "stays")}</span><b>{money(sum(shown))}</b></div> : null}
        </section>
      ) : null}

      {work?.kind === "unlock" ? (
        <DisbursementModal title={`Unlock ${work.payout.ownerName ?? "the owner"}'s code`} subtitle="Three wrong codes locked it. Old codes stop working." icon={<KeyRound className="h-5 w-5" />} onClose={() => setWork(null)} locked={busy}
          footer={<div className={css.row}>{problem ? <p role="alert" className={css.wrong}>{problem}</p> : null}<button type="button" className={css.main} disabled={busy || note.trim().length < 20} onClick={() => void finish(`${work.payout.ownerId}/withdrawal-otp/unlock`, { verifiedVia: via, verificationNote: note.trim(), supportCaseRef: caseRef.trim() || undefined }, `${work.payout.ownerName ?? "The owner"} can ask for a new code.`)}>{busy ? <Loader2 className={css.turn} aria-hidden /> : null}I checked, unlock it</button></div>}>
          <div className={css.form}>
            <Why>Someone may be guessing codes. Call the owner on the number NoLSAF already has, never one they just gave you.</Why>
            <label><span>How you checked it is them</span><select value={via} disabled={busy} onChange={(event) => setVia(event.target.value)}><option value="PHONE">Phone call</option><option value="VIDEO">Video call</option><option value="IN_PERSON">In person</option></select></label>
            <Reason label="What you checked" value={note} min={20} max={1000} busy={busy} hint="What you asked and what they answered" onChange={setNote} />
            <label><span>Support case, if any</span><input value={caseRef} maxLength={80} disabled={busy} onChange={(event) => setCaseRef(event.target.value)} /></label>
          </div>
        </DisbursementModal>
      ) : null}

      {work && work.kind !== "unlock" ? (
        <DisbursementModal title={money(Number(work.kind === "amount" ? work.stopped.totalAmount : work.payout.amount ?? 0))} subtitle={work.kind === "amount" ? `${work.stopped.ownerName ?? "Owner"} · ${work.stopped.destinationMasked}` : `${work.payout.ownerName ?? "Owner"} · ${work.payout.propertyTitle ?? "Property"}`} icon={<ShieldAlert className="h-5 w-5" />} onClose={() => setWork(null)} locked={busy} wide
          footer={<div className={css.row}>{problem ? <p role="alert" className={css.wrong}>{problem}</p> : null}<button type="button" className={css.quiet} disabled={busy || note.trim().length < 20} onClick={() => void resolve("RESET")}>Give it back to the owner</button><button type="button" className={css.main} disabled={busy || note.trim().length < 20 || (work.kind === "claim" && !work.payout.handoffStatus)} onClick={() => void resolve("RETRY")}>{busy ? <Loader2 className={css.turn} aria-hidden /> : null}Send it to the queue again</button></div>}>
          <div className={`${css.record} ${css.form}`}>
            {work.kind === "amount" ? <>
              <div className={css.scroll}><table><thead><tr><th>Claim</th><th className={css.right}>Reserved</th><th className={css.right}>To recover</th><th className={css.right}>Recovered</th></tr></thead><tbody>{work.stopped.allocations.map((part) => <tr key={part.releaseId} data-still><td>{part.invoiceNumber ?? "No number"}</td><td className={css.right}>{money(Number(part.grossAmount))}</td><td className={css.right}>{money(Number(part.recoveryDeduction))}</td><td className={css.right}>{money(part.recoveredOnInvoice)}</td></tr>)}</tbody></table></div>
              {work.stopped.transfers.length ? <Why>A transfer already exists: {work.stopped.transfers.map((t) => `${statusName(t.status)}, ${money(Number(t.amount))}, ${t.externalReferenceId}`).join("; ")}. It cannot be given back until that is settled.</Why> : <p>No transfer was made for it.</p>}
            </> : <>
              {work.payout.handoffError ? <Why>{work.payout.handoffError}</Why> : null}
              <p>{work.payout.handoffPlannedDeduction == null ? "The planned recovery is not known" : Number(work.payout.handoffPlannedDeduction) > 0 ? `${money(Number(work.payout.handoffPlannedDeduction))} was to be recovered from it` : "Nothing was to be recovered from it"}{work.payout.handoffAttempts ? `, and it was tried ${count(work.payout.handoffAttempts, "time", "times")}` : ""}.{work.payout.handoffStatus ? "" : " It is an older withdrawal without a saved account, so it can only be given back."}</p>
            </>}
            <Reason label="What you checked" value={note} min={20} max={1000} busy={busy} hint="The claim, any recovery, and AzamPay" onChange={setNote} />
          </div>
        </DisbursementModal>
      ) : null}
    </div>
  );
}
