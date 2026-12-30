"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Ban, BadgeCheck, Banknote, Hourglass, SearchCheck, Send, SendHorizontal, Undo2 } from "lucide-react";
import api from "@/lib/apiClient";
import AccountCard, { CardLead, Go } from "@/components/account/AccountCard";
import { moment, RefundSum, tzs, type RefundMoney } from "@/components/account/RefundFlow";
import { day } from "@/components/account/travel";
import { Part, StepLine, type Step } from "@/components/account-security/parts";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { isOver, reasonOf, tidy, WORD, type CancelRow } from "../model";
import css from "../cancel.module.css";

type Claim = CancelRow & {
  stay: string; canWithdraw: boolean; money: RefundMoney; reason: string | null; decisionNote: string | null; approvedAt: string | null; refundInitiatedAt: string | null; refundedAt: string | null;
  refundProvider: string | null; refundReference: string | null; messages: Array<{ id: number; senderRole: string; body: string; createdAt: string }>;
};

export default function CancellationPage() {
  const key = String(useParams<{ id: string }>()?.id ?? ""), router = useRouter();
  const [claim, setClaim] = useState<Claim | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [wrong, setWrong] = useState("");
  const talk = useRef<HTMLOListElement | null>(null), count = claim?.messages.length ?? 0;

  const load = useCallback(async (quiet = false) => {
    try {
      const { data } = await api.get<{ item: Claim }>(`/api/customer/cancellations/${encodeURIComponent(key)}`);
      setFailed(null); setClaim(data.item);
      if (/^\d+$/.test(key)) router.replace(`/account/cancellations/${encodeURIComponent(data.item.reference)}`);
    } catch (error) { if (!quiet) setFailed(error); }
  }, [key, router]);
  useEffect(() => { void load(); }, [load]);
  // Coming back to the page shows what NoLSAF did meanwhile.
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") void load(true); };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [load]);
  useEffect(() => { if (talk.current) talk.current.scrollTop = talk.current.scrollHeight; }, [count]);

  const back = <p><Link href="/account/cancellations" className={css.back}><ArrowLeft aria-hidden />Cancel a stay</Link></p>;
  if (failed) return <AccountCard title="Your cancellation" says={back}><PageProblem what="cancellation" cause={failed} back={{ href: "/account/cancellations", label: "Cancel a stay" }} onRetry={() => load()} compact /></AccountCard>;
  if (!claim) return <AccountCard title="Your cancellation" says={back}><div className={pay.wait} role="status" aria-label="Loading your cancellation"><i /><i /><i /></div></AccountCard>;

  const { status, money, booking } = claim, over = isOver(status), stage = { SUBMITTED: 0, REVIEWING: 1, NEED_INFO: 1, APPROVED: 2, REFUND_PENDING: 3, REFUNDED: 4, REJECTED: 1, WITHDRAWN: 0 }[status] ?? 0;
  const work = async (job: () => Promise<unknown>, or: string) => {
    setBusy(true); setWrong("");
    try { await job(); await load(true); return true; } catch (error) { setWrong(reasonOf(error, or)); void load(true); return false; } finally { setBusy(false); setSure(false); }
  };
  const says = {
    SUBMITTED: "NoLSAF will check it against the policy. Your booking still stands until then.", REVIEWING: "NoLSAF is checking your booking and payment.", NEED_INFO: "NoLSAF asked you something. Answer below.",
    APPROVED: `Your booking is closed and ${tzs(money.back)} is next.`, REFUND_PENDING: `${tzs(money.back)} is going back${claim.refundProvider ? ` by ${claim.refundProvider}` : " the way you paid"}, in 5 to 10 business days.`,
    REFUNDED: `${tzs(money.back)} went back${claim.refundProvider ? ` by ${claim.refundProvider}` : ""}${claim.refundReference ? `, reference ${claim.refundReference}` : ""}.`,
    REJECTED: "Your booking stays as it was. The reason is below.", WITHDRAWN: claim.decisionNote ? "You checked in, so your stay went ahead." : "You took the request back. Your booking stands and your code still works.",
  }[status] ?? "";
  const kept = status === "REJECTED" || status === "WITHDRAWN";
  const steps: Step[] = kept
    ? [{ Icon: Send, name: "Asked", text: day(claim.createdAt), done: true }, { Icon: status === "REJECTED" ? Ban : Undo2, name: WORD[status], text: day(claim.updatedAt), held: true }]
    : [
      { Icon: Send, name: "Asked", text: day(claim.createdAt), done: true },
      { Icon: SearchCheck, name: "Checked", text: status === "NEED_INFO" ? "Waiting for you" : stage > 1 ? "Done" : stage === 1 ? "Now" : "Next", done: stage > 1, strong: stage === 1, held: status === "NEED_INFO", later: stage < 1 },
      { Icon: BadgeCheck, name: "Approved", text: claim.approvedAt ? day(claim.approvedAt) : "", done: stage >= 2, later: stage < 2 },
      { Icon: Hourglass, name: "Refund sent", text: claim.refundInitiatedAt ? day(claim.refundInitiatedAt) : "", done: stage >= 4, strong: stage === 3, later: stage < 3 },
      { Icon: Banknote, name: "Refunded", text: claim.refundedAt ? day(claim.refundedAt) : "", done: stage >= 4, later: stage < 4 },
    ];

  return (
    <AccountCard title={tidy(booking.property.title)} says={back}>
      <CardLead label={`Cancelling ${day(booking.checkIn)} to ${day(booking.checkOut)}`} big={WORD[status] ?? "Closed"} says={[{ text: says, warm: status === "NEED_INFO" || status === "REJECTED" }]}>
        {claim.canWithdraw ? (sure
          ? <><button type="button" className={pay.ghost} disabled={busy} onClick={() => setSure(false)}>No, still cancel</button><button type="button" className={pay.go} disabled={busy} onClick={() => void work(() => api.post(`/api/customer/cancellations/${encodeURIComponent(claim.reference)}/withdraw`), "The request could not be taken back. Try again.")}><Undo2 aria-hidden />Yes, I am coming</button></>
          : <button type="button" className={pay.ghost} disabled={busy} onClick={() => setSure(true)}><Undo2 aria-hidden />Keep my stay</button>) : null}
        {sure ? null : <Go href={`/account/bookings/${encodeURIComponent(claim.stay)}`}>See the booking</Go>}
      </CardLead>
      {wrong ? <p className={css.wrong} role="alert">{wrong}</p> : null}
      <StepLine label="Your cancellation, step by step" steps={steps} />
      {kept ? null : <RefundSum money={money} sent={status === "REFUNDED"} />}

      <Part title="With NoLSAF">
        <ol className={css.talk} ref={talk}>
          {claim.reason ? <li data-me><p>{claim.reason}</p><time dateTime={claim.createdAt}>{moment(claim.createdAt)}</time></li> : null}
          {claim.messages.map((one) => { const me = one.senderRole === "USER"; return <li key={one.id} data-me={me || undefined}><p>{one.body}</p><time dateTime={one.createdAt}>{me ? "" : "NoLSAF, "}{moment(one.createdAt)}</time></li>; })}
          {!claim.reason && !count ? <li><time>Nothing written yet</time></li> : null}
        </ol>
        {over ? null : (
          <form className={css.write} onSubmit={(event) => { event.preventDefault(); const body = text.trim(); if (body && !busy) void work(() => api.post(`/api/customer/cancellations/${encodeURIComponent(claim.reference)}/messages`, { body }), "Your message was not sent. Try again.").then((sent) => { if (sent) setText(""); }); }}>
            <textarea data-field-focus rows={1} maxLength={4000} value={text} onChange={(event) => setText(event.target.value)} placeholder={status === "NEED_INFO" ? "Write your answer" : "Write to NoLSAF"} aria-label="Message to NoLSAF" />
            <button type="submit" className={pay.go} disabled={busy || !text.trim()}><SendHorizontal aria-hidden />Send</button>
          </form>
        )}
      </Part>
    </AccountCard>
  );
}
