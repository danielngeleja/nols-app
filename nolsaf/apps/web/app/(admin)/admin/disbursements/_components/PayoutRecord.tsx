"use client";

// One payout in a popup: who is paid and how much, how far it has gone, why it
// stopped if it did, everything AzamPay said, and the one thing to do next.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Check, Eye, Loader2, Send, X } from "lucide-react";
import apiClient from "@/lib/apiClient";
import PageProblem from "@/components/ui/PageProblem";
import DisbursementModal from "./DisbursementModal";
import { eatDate, eatTime, eventWords, flagsOf, initials, isStale, money, providerName, sourceName, tidyName, waited, whatWentWrong, type Payout } from "./payoutWords";
import css from "./desk.module.css";

type Step = { name: string; at?: string | null; note?: string; state: "done" | "now" | "next" | "bad" };

/** The payout's own path. Only times that were recorded are shown. */
function steps(p: Payout): Step[] {
  const auto = p.releaseLane === "AUTO", who = p.approvedBy?.name || p.approvedBy?.email;
  const passed = (statuses: string[]) => statuses.includes(p.status), sent = Boolean(p.submittedAt) || passed(["SUBMITTED", "PROCESSING", "PAID"]);
  const released = sent || p.status === "AUTHORIZED", approved = Boolean(p.approvedAt) || released || passed(["APPROVED", "BATCHED"]);
  const list: Step[] = [
    { name: "Requested", at: p.createdAt, state: "done" },
    { name: "Approved", at: p.approvedAt, note: approved ? (auto ? "by the system" : who ? `by ${who}` : undefined) : "waits for an admin", state: approved ? "done" : "next" },
    { name: "Released", note: released ? (auto ? "automatically" : "with a code") : auto ? "automatic" : "with a code", state: released ? "done" : "next" },
    { name: "Sent to AzamPay", at: p.submittedAt, state: sent ? "done" : "next" },
    p.status === "FAILED" ? { name: "Failed", at: p.failedAt, state: "bad" } : { name: "Paid", at: p.paidAt, state: p.status === "PAID" ? "done" : "next" },
  ];
  const waiting = list.findIndex((step) => step.state === "next");
  if (waiting >= 0) list[waiting].state = p.status === "SECURITY_REVIEW" || p.stoppedBecause ? "bad" : "now";
  // A payout can fail before it was ever sent.
  return p.status === "FAILED" ? list.filter((step) => step.state === "done" || step.state === "bad" && step.name === "Failed") : list;
}

export default function PayoutRecord({ payout: row, batchHref, busy, problem, said, onAct, onAgain, onClose }: {
  payout: Payout; batchHref: string | null; busy: string; problem: string; said: string;
  onAct: (payout: Payout, action: "approve" | "check-status") => void; onAgain: (payout: Payout) => void; onClose: () => void;
}) {
  const [full, setFull] = useState<Payout | null>(null), [cause, setCause] = useState<unknown>(null);
  const [number, setNumber] = useState(""), [reading, setReading] = useState(false), [numberProblem, setNumberProblem] = useState("");
  const load = useCallback(async () => {
    setCause(null);
    try { setFull((await apiClient.get(`/api/admin/disbursements/${row.id}`)).data?.disbursement ?? null); } catch (error) { setCause(error); }
  }, [row.id]);
  // Read again whenever the list says this payout moved.
  useEffect(() => { void load(); }, [load, row.status, row.pgReferenceId]);

  const showNumber = async () => {
    setReading(true); setNumberProblem("");
    try { setNumber(String((await apiClient.post(`/api/admin/disbursements/${row.id}/account-number`)).data?.accountNumber ?? "")); }
    catch (error) { setNumberProblem(whatWentWrong(error, "The number could not be read.")); } finally { setReading(false); }
  };

  const p: Payout = { ...row, approvedBy: full?.approvedBy, events: full?.events };
  const events = [...(p.events ?? [])].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  // A final answer that did not match this payout is kept but not applied. Say so where it stands.
  const heldId = ["SUBMITTED", "PROCESSING"].includes(p.status) && String(p.securityReviewReason ?? "").startsWith("Provider event correlation failure")
    ? events.find((event) => ["success", "failure"].includes(String(event.status ?? "").toLowerCase()))?.id : undefined;
  const why = p.stoppedBecause || p.securityReviewReason || (p.status === "FAILED" ? p.providerMessage : null) || (isStale(p) ? `No result from AzamPay for ${waited(p.submittedAt!)}.` : null);
  const returned = p.status === "FAILED" && p.sourceType === "OWNER_WITHDRAWAL", working = busy.endsWith(`-${p.id}`);

  const next = p.status === "REQUESTED" ? <button type="button" className={css.main} disabled={Boolean(busy)} onClick={() => onAct(p, "approve")}>{working ? <Loader2 className={css.turn} aria-hidden /> : <Check aria-hidden />}Approve {money(p.amount, p.currency)}</button>
    : ["SUBMITTED", "PROCESSING"].includes(p.status) && p.pgReferenceId ? <button type="button" className={css.main} disabled={Boolean(busy)} onClick={() => onAct(p, "check-status")}>{working ? <Loader2 className={css.turn} aria-hidden /> : <Send aria-hidden />}Ask AzamPay now</button>
    : p.status === "SECURITY_REVIEW" ? <Link className={css.main} href="/admin/disbursements/security-review">Open the review<ArrowRight aria-hidden /></Link>
    : batchHref && ["BATCHED", "AUTHORIZED"].includes(p.status) ? <Link className={css.main} href={batchHref}>Open its batch<ArrowRight aria-hidden /></Link>
    : p.status === "FAILED" && !returned ? <button type="button" className={css.main} disabled={Boolean(busy)} onClick={() => onAgain(p)}>Request it again<ArrowRight aria-hidden /></button> : null;

  return (
    <DisbursementModal title={money(p.amount, p.currency)} subtitle={`${sourceName(p.sourceType)} · ${p.externalReferenceId}`} icon={<b>{initials(p.payoutAccount.accountName)}</b>} onClose={onClose} locked={working} wide
      footer={next || returned || problem || said ? <div className={css.row}>{problem ? <p role="alert" className={css.wrong}>{problem}</p> : said ? <p role="status">{said}</p> : returned ? <p>The balance went back to the owner, who can withdraw again.</p> : null}{next}</div> : undefined}>
      <div className={css.record}>
        <div className={css.payee}>
          <p><b>{tidyName(p.payoutAccount.accountName)}</b><span>{providerName(p.payoutAccount.provider)} · <em>{number || p.payoutAccount.accountNumber}</em></span></p>
          {number ? null : <button type="button" className={css.quiet} disabled={reading} onClick={() => void showNumber()} title="Needs the finance code. Who looked is recorded.">{reading ? <Loader2 className={css.turn} aria-hidden /> : <Eye aria-hidden />}Show full number</button>}
        </div>
        {numberProblem ? <p role="alert" className={css.wrong}>{numberProblem}</p> : null}

        <ol className={css.path} aria-label="How far this payout has gone">
          {steps(p).map(({ name, at, note, state }) => (
            <li key={name} data-state={state}><i aria-hidden>{state === "done" ? <Check /> : state === "bad" ? <X /> : null}</i><b>{name}</b>{at ? <small>{eatDate(at)}<br />{eatTime(at)}</small> : null}{note ? <small>{note}</small> : null}</li>
          ))}
        </ol>

        {why ? <p className={css.why}><AlertTriangle aria-hidden />{why}</p> : null}
        {flagsOf(p).length ? <ul className={css.signals} aria-label="What the risk check noticed">{flagsOf(p).map((flag) => <li key={flag}><AlertTriangle aria-hidden />{flag}</li>)}</ul> : null}
        {p.sourceType === "TENANCY" ? <p><Link className={css.link} href={`/admin/long-stay/tenancies?view=all&transfer=${encodeURIComponent(p.externalReferenceId)}`}>See the request and receipt<ArrowRight aria-hidden /></Link></p> : null}

        {cause && !full ? <PageProblem what="history" title="The history did not open" cause={cause} onRetry={load} compact /> : !full ? <p className={css.faint}><Loader2 className={css.turn} aria-hidden /> Reading its history</p> : events.length === 0 ? <p className={css.faint}>AzamPay has not been contacted about it yet.</p> : (
          <ol className={css.events} aria-label="What AzamPay said, newest first">
            {events.map((event) => {
              const { title, outcome, tone } = eventWords(event), held = event.id === heldId;
              const refs = [event.pgReferenceId && `AzamPay ${event.pgReferenceId}`, event.fspReferenceId && `Network ${event.fspReferenceId}`, event.operator && providerName(event.operator)].filter(Boolean).join(" · ");
              return (
                <li key={event.id} data-tone={held ? "held" : tone}>
                  <p><b>{title}{outcome ? <span>, {held ? `${outcome}, kept but not applied` : outcome}</span> : null}</b><time dateTime={event.createdAt}>{eatDate(event.createdAt)}, {eatTime(event.createdAt)}</time></p>
                  {event.message ? <p>{event.message}</p> : null}
                  {refs ? <small>{refs}</small> : null}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </DisbursementModal>
  );
}
