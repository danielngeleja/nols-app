"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Ban, Check, ChevronRight, FileText, Hourglass, Mail, MessageCircleQuestion, Ticket, Undo2, Wallet, X } from "lucide-react";
import api from "@/lib/apiClient";
import AccountCard, { CardLead, Go } from "@/components/account/AccountCard";
import { moment, RefundClock, RefundRule, RefundSum, tzs } from "@/components/account/RefundFlow";
import { day } from "@/components/account/travel";
import { Part, Way, Ways } from "@/components/account-security/parts";
import PageProblem from "@/components/ui/PageProblem";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { HELP_EMAIL, reasonOf, tidy, WORD, type CancelRow, type StayToCancel } from "./model";
import css from "./cancel.module.css";

const REASONS = ["My plans changed", "I found another place", "Illness or emergency", "Wrong dates or place", "Problem with the place"];
const stayHref = (reference: string) => `/account/bookings/${encodeURIComponent(reference)}`, claimHref = (reference: string) => `/account/cancellations/${encodeURIComponent(reference)}`;

export default function CancelStayPage() {
  const router = useRouter();
  const wanted = useSearchParams()?.get("stay") ?? null;
  const [stays, setStays] = useState<StayToCancel[] | null>(null);
  const [rows, setRows] = useState<CancelRow[]>([]);
  const [failed, setFailed] = useState<unknown>(null);
  const [chosen, setChosen] = useState<string | null>(wanted);
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const [more, setMore] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [sending, setSending] = useState(false);
  const [wrong, setWrong] = useState("");

  const load = useCallback(async () => {
    setFailed(null);
    try {
      const [mine, asked] = await Promise.all([api.get<{ items: StayToCancel[] }>("/api/customer/cancellations/stays"), api.get<{ items: CancelRow[] }>("/api/customer/cancellations")]);
      setStays(mine.data.items); setRows(asked.data.items);
    } catch (error) { setFailed(error); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const back = <p><Link href="/account/bookings" className={css.back}><ArrowLeft aria-hidden />My stays</Link></p>;
  if (failed) return <AccountCard title="Cancel a stay" says={back}><PageProblem what="stays" cause={failed} back={{ href: "/account/bookings", label: "My stays" }} onRetry={load} compact /></AccountCard>;
  if (!stays) return <AccountCard title="Cancel a stay" says={back}><div className={pay.wait} role="status" aria-label="Loading your stays"><i /><i /><i /></div></AccountCard>;

  const stay = stays.find((one) => one.reference === chosen) ?? (wanted ? null : stays[0]) ?? null, now = Date.now();
  const pick = (reference: string) => { setChosen(reference); setAsking(false); setAgreed(false); setWrong(""); };
  const holds = stay && !stay.calledOff ? (stay.percent === 100 ? stay.until.full : stay.until.half) : null;
  const send = async () => {
    if (!stay || sending) return;
    setSending(true); setWrong("");
    try {
      const { data } = await api.post<{ request: { reference: string } }>("/api/customer/cancellations/request", { reference: stay.reference, reason: [why, more.trim()].filter(Boolean).join(". "), confirmPolicy: true, percent: stay.percent });
      router.push(claimHref(data.request.reference));
    } catch (error) {
      setWrong(reasonOf(error, "Your request was not sent. Check your connection and try again."));
      setAgreed(false); setSending(false);
      // The amount may have changed, or another tab may have asked already.
      void load();
    }
  };
  // Past both dates it is the policy; anything else (no proved payment) the server explains.
  const late = !!stay && now > Math.max(Date.parse(stay.until.full ?? "") || 0, Date.parse(stay.until.half ?? "") || 0);
  const dates = stay ? `${tidy(stay.title)}, ${day(stay.checkIn)} to ${day(stay.checkOut)}` : "";

  return (
    <AccountCard title="Cancel a stay" says={back}>
      {stays.length > 1 || (stays.length && !stay) ? (
        <div className={css.stays} role="group" aria-label="Which stay?">
          {stays.map((one) => <button key={one.reference} type="button" aria-pressed={one.reference === stay?.reference} onClick={() => pick(one.reference)}><i aria-hidden /><b>{tidy(one.title)}</b><span>{day(one.checkIn)} to {day(one.checkOut)}</span></button>)}
        </div>
      ) : null}

      {!stay ? (
        stays.length ? <CardLead label="That stay cannot be cancelled here" big="Choose another stay" says={[{ text: "It has begun, ended, or was already cancelled." }]}><Go href="/account/bookings">My stays</Go></CardLead>
          : <section aria-label="Nothing to cancel"><div className={css.nothing}><h2>You have nothing to cancel</h2><p>Once you pay for a stay, you see here exactly how much comes back. This is how it works:</p></div><RefundRule /></section>
      ) : stay.open ? (
        <CardLead label={dates} big="You already asked" says={[{ text: `${WORD[stay.open.status]}.`, warm: stay.open.status === "NEED_INFO" }]}><Go href={claimHref(stay.open.reference)} main>See my request</Go></CardLead>
      ) : stay.moving ? (
        <CardLead label={dates} big="This stay is being moved" says={[{ text: "Answer that first. Cancelling now could cost you money you should not lose." }]}><Go href={`${stayHref(stay.reference)}#move`} main>See my options</Go></CardLead>
      ) : !stay.eligible ? (
        <>
          <CardLead label={dates} big="No refund now" says={[{ text: late ? "It is too close to check-in. Your booking stays as it is, so you can still come." : stay.reason ?? "", warm: true }, ...(late ? [{ text: "Illness or an emergency? Write to us with proof." }] : [])]}>
            <a href={`mailto:${HELP_EMAIL}?subject=${encodeURIComponent(`Cancelling ${tidy(stay.title)}, ${day(stay.checkIn)}`)}`} className={pay.ghost}><Mail aria-hidden />Write to NoLSAF</a><Go href={stayHref(stay.reference)} main>Keep my stay</Go>
          </CardLead>
          {late ? <RefundClock until={stay.until} checkIn={stay.checkIn} now={now} /> : null}
        </>
      ) : (
        <>
          <CardLead label={dates} big={`You get back ${tzs(stay.back)}`} says={[
            ...(stay.calledOff ? [{ text: "The event will not happen, so the whole stay comes back." }] : []),
            ...(holds ? [{ text: `If you ask before ${moment(holds)}.`, warm: Date.parse(holds) - now < 24 * 3_600_000 }] : []),
            ...(stay.back <= 0 ? [{ text: "The charges are as high as the refund, so nothing would reach you.", warm: true }] : []),
          ]}>
            <Go href={stayHref(stay.reference)} main>Keep my stay</Go>
            {asking ? null : <button type="button" className={pay.ghost} onClick={() => setAsking(true)}>Cancel it</button>}
          </CardLead>
          {stay.calledOff ? null : <RefundClock until={stay.until} checkIn={stay.checkIn} now={now} />}
          <RefundSum money={stay} />
          {stay.entries ? <p className={css.entries} data-back={stay.entries.back || undefined}><Ticket aria-hidden /><span><b>{stay.entries.back ? `Your ${stay.entries.count === 1 ? "entry" : `${stay.entries.count} entries`} go${stay.entries.count === 1 ? "es" : ""} back too` : `Your ${stay.entries.count === 1 ? "entry stays" : `${stay.entries.count} entries stay`} good`}</b>{stay.entries.back ? ` Another ${tzs(stay.entries.amount)}, in full.` : " The last day to give an entry back has passed. You can still run, or change the name."}</span></p> : null}
          {asking ? (
            <Part title="Why are you cancelling?" side="Optional">
              <div className={css.ask}>
                <div className={css.chips} role="group" aria-label="Reason">{REASONS.map((one) => <button key={one} type="button" aria-pressed={why === one} onClick={() => setWhy(why === one ? null : one)}>{one}</button>)}</div>
                <textarea data-field-focus rows={2} maxLength={1500} value={more} onChange={(event) => setMore(event.target.value)} placeholder="Anything we should know" aria-label="Anything we should know" />
                <label className={css.agree}><input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} /><span>I read the <Link href="/cancellation-policy" target="_blank">cancellation policy</Link>. Once approved, my check-in code stops working.</span></label>
                {wrong ? <p className={css.wrong} role="alert">{wrong}</p> : null}
                <div className={css.acts}><button type="button" className={css.stop} disabled={!agreed || sending} onClick={() => void send()}><Check aria-hidden />{sending ? "Sending" : `Ask for ${tzs(stay.back)} back`}</button><button type="button" className={pay.ghost} disabled={sending} onClick={() => { setAsking(false); setWrong(""); }}><X aria-hidden />Not now</button></div>
              </div>
            </Part>
          ) : wrong ? <p className={css.wrong} role="alert">{wrong}</p> : null}
        </>
      )}

      {rows.length ? (
        <Part title="Your requests" side={`${rows.length}`}>
          <Ways>{rows.map((row) => (
            <Way key={row.id} Icon={row.status === "REFUNDED" ? Check : row.status === "REJECTED" ? Ban : row.status === "WITHDRAWN" ? Undo2 : row.status === "NEED_INFO" ? MessageCircleQuestion : Hourglass} on={row.status === "REFUNDED"} warm={row.status === "NEED_INFO"}
              name={tidy(row.booking.property.title)} text={`${WORD[row.status] ?? "Closed"}, asked ${day(row.createdAt)}`} side={<Link href={claimHref(row.reference)} className={css.open} aria-label={`Open the request for ${tidy(row.booking.property.title)}`}>Open<ChevronRight aria-hidden /></Link>} />
          ))}</Ways>
        </Part>
      ) : null}
      <div className={css.foot}><p><Wallet aria-hidden />Refunds go back the way you paid, in 5 to 10 business days</p><Link href="/cancellation-policy"><FileText aria-hidden />Full policy</Link><a href={`mailto:${HELP_EMAIL}`}><Mail aria-hidden />Write to us</a></div>
    </AccountCard>
  );
}
