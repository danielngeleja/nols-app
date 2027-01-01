"use client";

// One batch: how much leaves, to whom, how far it is, and its release. A person
// releases it with a passkey, a code, or by being a second admin; the server
// decides which. Data: /api/admin/disbursements/batches/:id.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, Check, Fingerprint, Loader2, LockOpen, ShieldCheck, X, Zap } from "lucide-react";
import AdminRecordGate from "@/components/admin/AdminRecordGate";
import DeskHeader, { DeskNext, DeskSplit } from "@/components/admin/DeskHeader";
import apiClient from "@/lib/apiClient";
import { passkeyErrorMessage, signWithPasskey } from "@/lib/passkeyConfirm";
import { whileVisible } from "@/lib/whileVisible";
import DisbursementModal from "../../_components/DisbursementModal";
import PayoutRecord from "../../_components/PayoutRecord";
import { ListState, Said, Why } from "../../_components/DeskBits";
import { count, eatDate, eatTime, flagsOf, initials, money, providerName, severe, sourceName, statusName, tidyName, whatWentWrong, type Payout } from "../../_components/payoutWords";
import css from "../../_components/desk.module.css";

type Person = { name: string | null; email: string | null } | null;
type Batch = { id: number; batchReference: string; status: string; totalAmount: string; currency: string; itemCount: number; createdAt: string; authorizedAt: string | null; formedBy: Person; authorizedBy: Person; items: Payout[]; mode?: "MANUAL" | "AUTO" };
/** How this admin may release it, as the server decided. */
type Authority = { method?: "PASSKEY" | "CODE"; isSelfRelease: boolean; formedByActor: boolean; challengeRequired: boolean; blocked: boolean };
type Code = { hint: string; sentAt: number; endsAt: number };

const who = (person: Person) => person?.name || person?.email || "an admin";
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const over = (item: Payout) => ["PAID", "FAILED", "RECOVERED", "RECOVERY_PENDING"].includes(item.status);

export default function BatchPage() {
  const params = useParams<{ id: string }>();
  return <AdminRecordGate kind="disbursement-batch" param={params?.id} backHref="/admin/disbursements/batches">{(id) => <BatchDesk id={id} />}</AdminRecordGate>;
}

function BatchDesk({ id }: { id: number }) {
  const router = useRouter();
  const [batch, setBatch] = useState<Batch | null>(null), [authority, setAuthority] = useState<Authority | null>(null), [loading, setLoading] = useState(true), [cause, setCause] = useState<unknown>(null);
  const [open, setOpen] = useState<number | null>(null), [asking, setAsking] = useState(""), [answer, setAnswer] = useState({ problem: "", said: "" });
  const [releasing, setReleasing] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(""), [said, setSaid] = useState("");
  const [code, setCode] = useState<Code | null>(null), [digits, setDigits] = useState(""), [sending, setSending] = useState(false), [now, setNow] = useState(() => Date.now());
  const path = `/api/admin/disbursements/batches/${id}`;

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try { const { data } = await apiClient.get(path); setBatch(data?.batch ?? null); setAuthority(data?.release ?? null); setCause(null); }
    catch (error) { if (!silent) setCause(error); } finally { if (!silent) setLoading(false); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  const moving = batch?.status === "AUTHORIZED" || batch?.status === "PROCESSING";
  useEffect(() => moving ? whileVisible(() => load(true), 15_000) : undefined, [moving, load]);
  useEffect(() => { if (!code) return; const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, [code]);

  const left = code ? Math.max(0, Math.ceil((code.endsAt - now) / 1000)) : 0, again = code ? Math.max(0, 30 - Math.floor((now - code.sentAt) / 1000)) : 0;
  const passkey = authority?.challengeRequired === true && authority.method === "PASSKEY", needsCode = authority?.challengeRequired === true && !passkey;
  const dropCode = () => { setCode(null); setDigits(""); };

  const sendCode = async () => {
    setSending(true); setProblem("");
    try {
      const { data } = await apiClient.post(`${path}/release-challenge`), sentAt = Date.now(), ends = Date.parse(data?.expiresAt);
      setNow(sentAt); setDigits(""); setCode({ hint: data?.hint || "Sent to the email or phone on your account.", sentAt, endsAt: Number.isFinite(ends) ? ends : sentAt + 600_000 });
    } catch (error) { setProblem(whatWentWrong(error, "The code could not be sent.")); } finally { setSending(false); }
  };
  const release = async () => {
    setBusy(true); setProblem(""); setSaid("");
    try {
      // The passkey signs this batch's own contents, so it approves nothing else.
      const proof = passkey ? { passkey: await signWithPasskey((await apiClient.post(`${path}/release-passkey/options`)).data?.publicKey) } : needsCode ? { releaseCode: digits } : {};
      await apiClient.post(`${path}/authorize`, proof);
      setSaid("Released. AzamPay receives it within a minute, and this page follows along.");
      dropCode(); setReleasing(false);
    } catch (error: any) {
      setProblem(passkeyErrorMessage(error) || whatWentWrong(error, "The batch could not be released."));
      // A used code never works twice.
      if (error?.response?.data?.challengeRequired) dropCode();
    } finally {
      setBusy(false);
      // Also after a refusal: a failed check can have frozen the batch.
      void load(true);
    }
  };
  const ask = async (item: Payout) => {
    setAsking(`check-${item.id}`); setAnswer({ problem: "", said: "" });
    try { await apiClient.post(`/api/admin/disbursements/${item.id}/check-status`); setAnswer({ problem: "", said: "AzamPay answered. This is the latest." }); await load(true); }
    catch (error) { setAnswer({ problem: whatWentWrong(error, "AzamPay could not be asked."), said: "" }); } finally { setAsking(""); }
  };

  const back = [{ href: "/admin/disbursements/batches", label: "All batches" }];
  if (!batch) return (
    <div className={css.desk}>
      <DeskHeader title="Batch" busy={loading} onRefresh={() => void load()} links={back} />
      <section className={css.list}><ListState what="batch" cause={cause} loading={loading} empty="This batch is not here." onRetry={() => load()} /></section>
    </div>
  );

  const { items, status } = batch, auto = batch.mode === "AUTO", draft = status === "DRAFT", total = money(Number(batch.totalAmount), batch.currency);
  const paid = items.filter((item) => item.status === "PAID").length, failed = items.filter((item) => item.status === "FAILED").length, held = items.filter((item) => item.status === "SECURITY_REVIEW").length;
  const released = Boolean(batch.authorizedAt), settled = items.filter(over).length, stopped = items.filter((item) => item.stoppedBecause).length, warned = items.filter((item) => flagsOf(item).length || severe(item)).length;
  const canRelease = draft && !auto && !authority?.blocked, gone = batch.itemCount - items.length, shown = items.find((item) => item.id === open);
  const steps: Array<{ name: string; state: "done" | "now" | "next" | "bad"; note: ReactNode }> = [
    { name: "Formed", state: "done", note: <>{eatDate(batch.createdAt)}, {eatTime(batch.createdAt)}<br />by {auto ? "the system" : who(batch.formedBy)}</> },
    { name: "Released", state: released ? "done" : status === "SECURITY_REVIEW" ? "bad" : draft ? "now" : "next", note: released ? <>{eatDate(batch.authorizedAt!)}, {eatTime(batch.authorizedAt!)}<br />by {auto ? "the system" : who(batch.authorizedBy)}</> : status === "SECURITY_REVIEW" ? "stopped by a check" : auto ? "by the system" : "waits for an admin" },
    { name: "Sent", state: status === "COMPLETED" ? "done" : status === "SECURITY_REVIEW" && released ? "bad" : moving ? "now" : "next", note: moving ? `${settled} of ${items.length} answered` : status === "COMPLETED" ? "to AzamPay" : "" },
    { name: "Finished", state: status === "COMPLETED" ? "done" : "next", note: status === "COMPLETED" ? failed ? `${failed} failed` : "all paid" : "" },
  ];
  const line = canRelease ? { need: true, text: "Waits for your release." }
    : draft && auto ? { need: false, text: "The system releases it when today's automatic limit allows." }
    : draft ? { need: true, text: `You ${authority?.formedByActor ? "formed this batch" : "approved payouts in it"}, so another admin has to release it.` }
    : status === "SECURITY_REVIEW" ? { need: true, text: "Something changed after it was formed, so it is stopped." }
    : status === "ABANDONED" ? { need: false, text: "Closed. Its payouts were cleared and went into another batch." }
    : stopped ? { need: true, text: `${count(stopped, "payout is", "payouts are")} not being sent. Open it to see why.` }
    : failed ? { need: true, text: `${count(failed, "payout", "payouts")} failed. Open it to see why.` }
    : moving ? { need: false, text: "On its way. This page updates by itself." } : { need: false, text: "Every payout was paid." };

  return (
    <div className={css.desk}>
      <DeskHeader title={batch.batchReference} busy={loading} onRefresh={() => void load()} links={back}
        scene={<>
          <div className={css.sum} data-plain>
            <p><b>{total}</b>to {count(batch.itemCount, "payee", "payees")}{auto ? <span className={css.where}><Zap aria-hidden />automatic</span> : null}</p>
            {released && items.length ? <DeskSplit parts={[{ name: "Paid", count: paid, tone: "deep" }, { name: "On the way", count: items.length - paid - failed - held, tone: "blue" }, { name: "Failed or held", count: failed + held, tone: "orange" }]} /> : null}
            {gone > 0 ? <p>{count(gone, "payout has", "payouts have")} left it since. The total is what it held when it was formed.</p> : null}
          </div>
          {status === "ABANDONED" ? null : <div className={css.journey}><ol className={css.path} aria-label="How far this batch has gone">{steps.map(({ name, state, note }) => <li key={name} data-state={state}><i aria-hidden>{state === "done" ? <Check /> : state === "bad" ? <X /> : null}</i><b>{name}</b>{note ? <small>{note}</small> : null}</li>)}</ol></div>}
        </>}
        foot={<><p data-need={line.need || undefined}>{line.text}</p>{canRelease ? <button type="button" className={css.main} style={{ marginLeft: "auto" }} onClick={() => { setProblem(""); setSaid(""); setReleasing(true); }}><LockOpen aria-hidden />Release {total}</button> : status === "SECURITY_REVIEW" ? <span style={{ marginLeft: "auto" }}><DeskNext href="/admin/disbursements/security-review">Open the review</DeskNext></span> : null}</>} />

      {said ? <Said onClose={() => setSaid("")}>{said}</Said> : null}
      {cause ? <Why>These are the last figures. The batch could not be read again.</Why> : null}

      <section className={css.list}>
        {!items.length ? <p className={css.empty}>No payout is left in this batch.</p> : <>
          <div className={css.scroll}>
            <table>
              <thead><tr><th>Paid to</th><th>For</th><th>Where it is</th><th>Risk check</th><th className={css.right}>Amount</th></tr></thead>
              <tbody>
                {items.map((item) => {
                  const flags = flagsOf(item), pick = () => { setAnswer({ problem: "", said: "" }); setOpen(item.id); };
                  return (
                    <tr key={item.id} onClick={pick}>
                      <td><div className={css.who}><i aria-hidden>{initials(item.payoutAccount.accountName)}</i><span><button type="button" onClick={(event) => { event.stopPropagation(); pick(); }}>{tidyName(item.payoutAccount.accountName)}</button><small>{providerName(item.payoutAccount.provider)} · {item.payoutAccount.accountNumber}</small></span></div></td>
                      <td>{sourceName(item.sourceType)}<small className={css.ref}>{item.externalReferenceId}</small></td>
                      <td className={css.wrap}><span className={css.where} data-tone={item.stoppedBecause || ["FAILED", "SECURITY_REVIEW"].includes(item.status) ? "bad" : item.status === "PAID" ? "paid" : undefined}>{statusName(item.status)}</span>{item.stoppedBecause || item.status === "FAILED" && item.providerMessage ? <small>{item.stoppedBecause || item.providerMessage}</small> : null}</td>
                      <td className={css.wrap}>{flags.length ? <><span className={css.where} data-tone={severe(item) ? "bad" : "need"}>{item.riskLevel ? tidyName(item.riskLevel) : "Noticed"}</span><small>{flags[0]}{flags.length > 1 ? ` and ${flags.length - 1} more` : ""}</small></> : <span className={css.where} data-tone={severe(item) ? "bad" : undefined}>{severe(item) ? tidyName(item.riskLevel!) : item.riskLevel ? "Clear" : "Not scored"}</span>}</td>
                      <td className={css.right}><b>{money(item.amount, item.currency)}</b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className={css.pager}><span>{count(items.length, "payout", "payouts")}</span><b>{money(items.reduce((sum, item) => sum + Number(item.amount), 0), batch.currency)}</b></div>
        </>}
      </section>

      {shown ? <PayoutRecord payout={shown} batchHref={null} busy={asking} problem={answer.problem} said={answer.said} onClose={() => setOpen(null)} onAgain={() => router.push("/admin/disbursements")} onAct={(item, action) => { if (action === "check-status") void ask(item); }} /> : null}

      {releasing && canRelease ? (
        <DisbursementModal title={`Release ${total}`} subtitle={`${batch.batchReference} · ${count(items.length, "payee", "payees")}`} icon={<LockOpen className="h-5 w-5" />} onClose={() => { setReleasing(false); dropCode(); }} locked={busy} wide
          footer={<div className={css.row}>{problem ? <p role="alert" className={css.wrong}>{problem}</p> : <p>Every account is checked again first. If anything changed, nothing is sent.</p>}<button type="button" className={css.main} disabled={busy || needsCode && (digits.length !== 6 || left <= 0)} onClick={() => void release()}>{busy ? <Loader2 className={css.turn} aria-hidden /> : passkey ? <Fingerprint aria-hidden /> : <LockOpen aria-hidden />}{passkey ? "Confirm with passkey" : "Release it"}</button></div>}>
          <div className={css.form}>
            {warned ? <Why>{count(warned, "payout has", "payouts have")} a warning. Close this and open {warned === 1 ? "it" : "them"} first if you have not.</Why> : null}
            <div className={`${css.scroll} ${css.short}`}><table><tbody>{items.map((item) => (
              <tr key={item.id} data-still><td><strong>{tidyName(item.payoutAccount.accountName)}</strong><small>{providerName(item.payoutAccount.provider)} · {item.payoutAccount.accountNumber}</small></td><td>{flagsOf(item).length || severe(item) ? <span className={css.where} data-tone="need"><AlertTriangle aria-label="Has a warning" /></span> : null}</td><td className={css.right}><b>{money(item.amount, item.currency)}</b></td></tr>
            ))}</tbody></table></div>
            {passkey ? <p className={css.sign}><Fingerprint aria-hidden /><span>Your fingerprint, face or device PIN approves this batch and nothing else.</span></p>
              : needsCode ? <>
                <div className={css.code}>
                  <button type="button" className={css.quiet} disabled={sending || busy || again > 0} onClick={() => void sendCode()}>{sending ? <Loader2 className={css.turn} aria-hidden /> : <ShieldCheck aria-hidden />}{!code ? "Send me a code" : again ? `Send again in ${again}s` : "Send again"}</button>
                  <label><span>Six-digit code</span><input key={code?.sentAt ?? 0} value={digits} inputMode="numeric" autoComplete="one-time-code" autoFocus={Boolean(code)} disabled={!code || busy} onChange={(event) => setDigits(event.target.value.replace(/\D/g, "").slice(0, 6))} onKeyDown={(event) => { if (event.key === "Enter" && digits.length === 6 && left > 0 && !busy) void release(); }} /></label>
                </div>
                <p className={left > 0 || !code ? css.faint : css.wrong}>{!code ? "It goes to the email or phone on your admin account." : left > 0 ? `${code.hint} It works for ${clock(left)}.` : "The code has run out. Send a new one."}</p>
              </> : <p className={css.sign}><ShieldCheck aria-hidden /><span>Another admin formed it, so you are the second pair of eyes. No code is needed.</span></p>}
          </div>
        </DisbursementModal>
      ) : null}
    </div>
  );
}
