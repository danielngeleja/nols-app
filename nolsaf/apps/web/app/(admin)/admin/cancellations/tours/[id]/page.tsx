"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { BadgeCheck, Ban, FileText, HandCoins, MessageCircleQuestion, Send, ThumbsUp } from "lucide-react";
import api from "@/lib/apiClient";
import { useNameThisRecord } from "@/lib/adminRecordName";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import AdminRecordGate from "@/components/admin/AdminRecordGate";
import PageProblem from "@/components/ui/PageProblem";
import { cash, day, plain, reason, time, type Charges, type Payment, type Step } from "../../model";
import { Decide, MoneyLine, Popup, RecordHead, Ticks, Waiting, type Choice } from "../../parts";
import css from "../../cancellations.module.css";

type Cost = { kind: string; description: string; amount: number; evidenceUrl: string; disclosedBeforePayment?: boolean };
type TourCase = {
  id: number; status: string; step: Step; says: string; decision: string | null; askedAt: string; movedAt: string; decidedAt: string | null; refundedAt: string | null; reviewedAt: string | null;
  booking: { code: string; title: string; place: string | null; startDate: string | null; status: string; currency: string; travellers: number; guest: string | null; email: string | null; phone: string | null };
  payment: Payment; policy: { rule: string | null; percent: number; says: string | null }; percent: number; refund: number; refundReference: string | null; charges: Charges;
  operator: { needed: boolean; toldAt: string | null; answeredAt: string | null; dueAt: string | null; waiting: boolean; paidOut: boolean };
  costs: Cost[]; asked: string | null; files: Array<{ url: string; name: string; at: string }>; recovery: { amount: number; left: number; open: boolean; reference: string | null } | null; story: Array<{ type: string; message: string | null; at: string }>;
};
type Act = "DELIVER_TO_OPERATOR" | "REQUEST_EVIDENCE" | "APPROVE_CANCELLATION" | "REJECT" | "RECORD_REFUND" | "RECORD_RECOVERY";
const ACTS: Record<Act, Omit<Choice, "key" | "stop"> & { title: string; tells: string; action: string; asks: string }> = {
  DELIVER_TO_OPERATOR: { label: "Tell the operator", says: "They have not seen this yet", Icon: Send, title: "Tell the operator", tells: "The operator gets this request and can answer or send costs.", action: "Send it", asks: "What should they know?" },
  APPROVE_CANCELLATION: { label: "Approve", says: "Close the booking and queue the refund", Icon: ThumbsUp, main: true, title: "Approve this cancellation", tells: "The booking closes. The traveller and the operator are told.", action: "Approve", asks: "Why?" },
  REQUEST_EVIDENCE: { label: "Ask for papers", says: "The traveller uploads them", Icon: MessageCircleQuestion, title: "Ask the traveller for papers", tells: "The traveller is asked to upload what you need.", action: "Ask", asks: "What do you need?" },
  REJECT: { label: "Refuse", says: "The booking stays as it is", Icon: Ban, hot: true, title: "Refuse this request", tells: "The tour goes ahead and the traveller is told why. This cannot be undone.", action: "Refuse", asks: "Why is it refused?" },
  RECORD_REFUND: { label: "Confirm the refund was sent", says: "Needs the provider's reference", Icon: BadgeCheck, main: true, title: "Confirm the refund was sent", tells: "Do this only once the money has left. This cannot be undone.", action: "Money was sent", asks: "Note" },
  RECORD_RECOVERY: { label: "The operator paid back", says: "Needs the receipt number", Icon: HandCoins, title: "The operator paid back", tells: "Record this once the operator's money has arrived.", action: "It arrived", asks: "How was it settled?" },
};
const STORY: Record<string, string> = {
  ELIGIBILITY_CALCULATED: "Request received", REQUEST_EVIDENCE: "We asked for papers", TRAVELER_EVIDENCE_SUBMITTED: "Traveller sent papers", OPERATOR_NOTIFIED: "Operator told", OPERATOR_RECEIVED: "Operator received it", ACKNOWLEDGE: "Operator answered", ESCALATE: "Operator passed it to us",
  OPERATOR_COST_EVIDENCE: "Operator sent costs", APPROVE_CANCELLATION: "Approved", REJECT: "Refused", RECORD_REFUND: "Refund sent", RECORD_RECOVERY: "Operator paid back", AUTO_CANCELLED_UNPAID: "Closed, never paid", WITHDRAWN: "Traveller took it back",
};
/** Deciding before the operator could answer must be explained properly. */
const URGENT_MIN = 20;

export default function TourCancellationPage() {
  const params = useParams<{ id?: string | string[] }>();
  return <AdminRecordGate kind="tour-case" param={params?.id} backHref="/admin/cancellations?service=tours">{(id) => <TourCancellation id={id} />}</AdminRecordGate>;
}

function TourCancellation({ id }: { id: number }) {
  const [item, setItem] = useState<TourCase | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState<unknown>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Act | null>(null);
  const [note, setNote] = useState(""), [reference, setReference] = useState(""), [bank, setBank] = useState(""), [percent, setPercent] = useState("0"), [ours, setOurs] = useState(false), [left, setLeft] = useState<number[]>([]);
  useNameThisRecord(item?.booking.title);

  const { keep, drop } = useFinanceRetry();
  const load = useCallback(async () => {
    setBusy(true);
    try { setItem((await api.get<{ case: TourCase }>(`/api/admin/cancellations/tours/${id}`)).data.case); setFailed(null); } catch (error) { setFailed(error); } finally { setBusy(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (!item) return failed ? <PageProblem what="cancellation" cause={failed} back={{ href: "/admin/cancellations?service=tours", label: "Cancellations" }} onRetry={load} /> : <Waiting text="Opening the cancellation" />;
  const { booking, payment, operator, costs, step, recovery } = item, money = (amount: number) => cash(amount, booking.currency), undecided = ["asked", "review", "guest"].includes(step), final = chosen === "APPROVE_CANCELLATION" || chosen === "REJECT";
  const urgent = operator.waiting || (operator.needed && !operator.toldAt), kept = costs.filter((_, i) => !left.includes(i)), share = ours ? 100 : Math.min(100, Math.max(0, Number(percent) || 0));
  // The server repeats this sum; a cost that was not told before payment is not taken off there either.
  const taken = ours ? 0 : kept.filter((cost) => cost.kind !== "NON_REFUNDABLE_COMPONENT" || cost.disclosedBeforePayment).reduce((sum, cost) => sum + Number(cost.amount), 0), back = Math.max(0, Math.round(payment.paid * share) / 100 - taken);
  const choose = (key: string) => { setNote(""); setReference(""); setBank(""); setPercent(String(item.policy.percent)); setOurs(false); setLeft([]); setWrong(null); setChosen(key as Act); };
  const send = async (action: Act): Promise<void> => {
    setBusy(true);
    setWrong(null);
    try {
      await api.post(`/api/admin/cancellations/tours/${id}/action`, {
        action, reason: note.trim(), ...(final && urgent ? { overrideOperatorResponse: true } : {}), ...(action === "APPROVE_CANCELLATION" ? { refundPercent: share, deductions: kept, operatorCaused: ours } : {}),
        ...(action === "RECORD_REFUND" ? { refundReference: reference.trim(), actualBankCharges: Number(bank) || undefined } : {}), ...(action === "RECORD_RECOVERY" ? { recoveryReference: reference.trim() } : {}),
      });
      setChosen(null);
      await load();
    } catch (error) { setWrong(keep(error, () => void send(action)) ? "Enter your finance code to go on." : reason(error)); setBusy(false); }
  };
  const acts: Act[] = [...(undecided ? (["APPROVE_CANCELLATION", "REQUEST_EVIDENCE", ...(operator.toldAt || !payment.proved ? [] : ["DELIVER_TO_OPERATOR"]), "REJECT"] as Act[]) : step === "refund" ? (["RECORD_REFUND"] as Act[]) : []), ...(recovery?.open ? (["RECORD_RECOVERY"] as Act[]) : [])];
  const choices = acts.map((key): Choice => ({ key, ...ACTS[key], stop: busy ? "One moment" : key === "APPROVE_CANCELLATION" && !payment.proved ? "The payment is not proved yet" : null }));
  const ask = chosen && ACTS[chosen], needsReference = chosen === "RECORD_REFUND" || chosen === "RECORD_RECOVERY", ready = note.trim().length >= (final && urgent ? URGENT_MIN : 2) && (!needsReference || reference.trim().length >= 3);

  return (
    <div className={css.page}>
      <section className={css.card}>
        <RecordHead back="/admin/cancellations?service=tours" title={booking.title} facts={[booking.guest, booking.code]} step={step} busy={busy} onAgain={() => void load()}
          dates={{ asked: item.askedAt, review: item.reviewedAt, refund: item.decidedAt, refunded: item.refundedAt, refused: item.decidedAt, closed: item.movedAt }} />
        <MoneyLine paid={payment.paid} percent={item.percent} refund={item.refund} charges={item.charges} currency={booking.currency} sent={step === "refunded"} />
      </section>

      <div className={css.two}>
        <div>
          <section className={css.card}>
            <h2 className={css.title}>What we know</h2>
            <Ticks items={[
              { ok: payment.proved, yes: "Payment proved", no: "Payment not proved" }, { ok: item.policy.percent > 0, yes: "Inside the policy", no: "Outside the policy" },
              { ok: Boolean(operator.toldAt), yes: "Operator told", no: "Operator not told" }, { ok: Boolean(operator.answeredAt), yes: "Operator answered", no: operator.waiting ? `Operator has until ${time(operator.dueAt)}` : "Operator has not answered" },
            ]} />
            <dl className={css.facts}>
              <div><dt>Reason</dt><dd>{item.says}</dd></div>
              <div><dt>Tour</dt><dd>{[booking.place, `starts ${booking.startDate ? day(booking.startDate) : "on a day not set"}`, `${booking.travellers} ${booking.travellers === 1 ? "traveller" : "travellers"}`].filter(Boolean).join(" · ")}</dd></div>
              <div><dt>Traveller</dt><dd>{[booking.guest, booking.phone, booking.email].filter(Boolean).join(" · ") || "No contact kept"}</dd></div>
              <div><dt>Payment</dt><dd>{[payment.method, payment.paidAt && day(payment.paidAt)].filter(Boolean).join(" · ") || "Nothing kept"}{payment.reference && <code>{payment.reference}</code>}</dd></div>
              <div><dt>Policy</dt><dd>{plain(item.policy.rule) ?? "Needs your judgement"}{item.policy.says && <small>{item.policy.says}</small>}</dd></div>
              {item.refundReference && <div><dt>Refund</dt><dd><code>{item.refundReference}</code></dd></div>}
              {recovery && <div><dt>Operator owes</dt><dd>{recovery.open ? `${money(recovery.left)} still to come back, of ${money(recovery.amount)}` : `${money(recovery.amount)}, all back`}{recovery.reference && <code>{recovery.reference}</code>}</dd></div>}
            </dl>
          </section>

          {(item.files.length > 0 || costs.length > 0 || item.asked) && (
            <section className={css.card}>
              <h2 className={css.title}>Papers</h2>
              {item.asked && <p className={css.quote}>{item.asked}</p>}
              <ul className={css.papers}>
                {item.files.map((file, i) => <li key={`${file.url}-${i}`}><FileText aria-hidden /><span><b>{file.name}</b>Traveller, {time(file.at)}</span><a href={file.url} target="_blank" rel="noreferrer">Open</a></li>)}
                {costs.map((cost, i) => <li key={`${cost.evidenceUrl}-${i}`}><FileText aria-hidden /><span><b>{cost.description}</b>Operator cost, {money(Number(cost.amount))}</span><a href={cost.evidenceUrl} target="_blank" rel="noreferrer">Open</a></li>)}
              </ul>
            </section>
          )}

          <section className={css.card}>
            <h2 className={css.title}>What happened</h2>
            <ol className={css.story}>{item.story.map((one, i) => <li key={i}><b>{STORY[one.type] ?? one.type.replace(/_/g, " ").toLowerCase()}</b><time dateTime={one.at}>{time(one.at)}</time>{one.message && <p>{one.message}</p>}</li>)}</ol>
          </section>
        </div>
        <aside><Decide step={step} note={item.decision} choices={choices} onChoose={choose} /></aside>
      </div>

      {chosen && ask && (
        <Popup key={chosen} Icon={ask.Icon} title={ask.title} says={ask.tells} action={ask.action} hot={ask.hot} busy={busy} off={!ready} wrong={wrong} onClose={() => { drop(); setChosen(null); }} onSend={() => void send(chosen)}>
          {chosen === "APPROVE_CANCELLATION" && (
            <>
              <p className={css.sum} aria-live="polite"><b>{money(back)}</b>{share}% of {money(payment.paid)}{taken > 0 && `, less ${money(taken)}`}</p>
              <label className={css.tick}><input type="checkbox" checked={ours} onChange={(event) => setOurs(event.target.checked)} /><span>The operator or NoLSAF caused it, so everything goes back</span></label>
              {!ours && <label><span>Give back (%), the policy says {item.policy.percent}</span><input type="number" min={0} max={100} value={percent} onChange={(event) => setPercent(event.target.value)} /></label>}
              {!ours && costs.map((cost, i) => <label key={i} className={css.tick}><input type="checkbox" checked={!left.includes(i)} onChange={() => setLeft((now) => (now.includes(i) ? now.filter((one) => one !== i) : [...now, i]))} /><span>Take off {money(Number(cost.amount))}: {cost.description}</span></label>)}
              {operator.paidOut && <p className={css.says}>The operator was already paid, so what goes back becomes their debt to us.</p>}
            </>
          )}
          {chosen === "RECORD_REFUND" && <p className={css.sum}><b>{money(item.charges.netRefundAmount ?? item.refund)}</b>before any bank charge</p>}
          {chosen === "RECORD_RECOVERY" && recovery && <p className={css.sum}><b>{money(recovery.left)}</b>still to come back</p>}
          {needsReference && <label><span>{chosen === "RECORD_REFUND" ? "Provider reference" : "Receipt number"}</span><input autoFocus value={reference} maxLength={160} onChange={(event) => setReference(event.target.value)} /></label>}
          {chosen === "RECORD_REFUND" && <label><span>Bank charge, if any ({booking.currency})</span><input inputMode="decimal" value={bank} onChange={(event) => setBank(event.target.value.replace(/[^\d.]/g, ""))} /></label>}
          {final && urgent && <p className={css.urgent}>{operator.toldAt ? `The operator can answer until ${time(operator.dueAt)}.` : "The operator has not been told."} Deciding now is kept on record, so write at least {URGENT_MIN} letters.</p>}
          <label><span>{ask.asks}</span><textarea autoFocus={!needsReference} rows={3} maxLength={4000} value={note} onChange={(event) => setNote(event.target.value)} /></label>
        </Popup>
      )}
    </div>
  );
}
