"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { BadgeCheck, Ban, Hourglass, Loader2, MessageCircleQuestion, ScanSearch, SendHorizontal, ThumbsUp, TriangleAlert } from "lucide-react";
import api from "@/lib/apiClient";
import { useNameThisRecord } from "@/lib/adminRecordName";
import { useAdminHref } from "@/lib/adminRecordRefs";
import { useFinanceRetry } from "@/lib/useFinanceRetry";
import RefundTo from "@/components/admin/RefundTo";
import AdminRecordGate from "@/components/admin/AdminRecordGate";
import PageProblem from "@/components/ui/PageProblem";
import { cash, day, plain, reason, time, type Charges, type Payment, type Step } from "../model";
import { Decide, MoneyLine, Popup, RecordHead, Ticks, Waiting, type Choice } from "../parts";
import css from "../cancellations.module.css";

type Move = "REVIEWING" | "NEED_INFO" | "APPROVED" | "REJECTED" | "REFUND_PENDING" | "REFUNDED";
type Data = {
  item: {
    id: number; status: string; bookingCode: string; reason: string | null; decisionNote: string | null; policyEligible: boolean; policyRefundPercent: number | null; policyRule: string | null; reviewedAt: string | null; approvedAt: string | null; refundAmount: number | string | null;
    refundProvider: string | null; refundReference: string | null; refundedAt: string | null; createdAt: string; updatedAt: string;
    user: { name: string | null; email: string | null; phone: string | null };
    booking: { checkIn: string; checkOut: string; totalAmount: number | string; status: string; guestName: string | null; guestPhone: string | null; property: { id: number; title: string; regionName: string | null; city: string | null; district: string | null }; code: { status: string } | null };
    messages: Array<{ id: number; senderRole: string; body: string; createdAt: string }>;
  };
  payment: Payment; refund: number; charges: Charges; checks: { payment: boolean; code: boolean; guest: boolean; policy: boolean; unused?: boolean }; next: Move[];
};
const STEP: Record<string, Step> = { SUBMITTED: "asked", REVIEWING: "review", NEED_INFO: "guest", APPROVED: "refund", REFUND_PENDING: "refund", REFUNDED: "refunded", REJECTED: "refused" };
const MOVES: Record<Move, Omit<Choice, "key" | "stop"> & { title: string; tells: string; action: string }> = {
  REVIEWING: { label: "Start the review", says: "The guest and the owner are told", Icon: ScanSearch, main: true, title: "", tells: "", action: "" },
  APPROVED: { label: "Approve", says: "Close the booking and queue the refund", Icon: ThumbsUp, main: true, title: "Approve this cancellation", tells: "The booking closes and its code stops working. The guest and the owner are told.", action: "Approve" },
  NEED_INFO: { label: "Ask the guest", says: "It comes back when they answer", Icon: MessageCircleQuestion, title: "Ask the guest", tells: "The guest reads this in their messages. It comes back to you when they answer.", action: "Send the question" },
  REJECTED: { label: "Refuse", says: "The booking stays as it is", Icon: Ban, hot: true, title: "Refuse this request", tells: "The booking stays open and the guest is told why. This cannot be undone.", action: "Refuse" },
  REFUND_PENDING: { label: "Send the refund to payment", says: "Say how the money goes back", Icon: Hourglass, main: true, title: "Send the refund to payment", tells: "This records how the money goes back. Sending it is still done at the provider.", action: "Add to payments" },
  REFUNDED: { label: "Confirm the refund was sent", says: "Needs the provider's reference", Icon: BadgeCheck, main: true, title: "Confirm the refund was sent", tells: "Do this only once the money has left. This cannot be undone.", action: "Money was sent" },
};
const NOTED: Move[] = ["NEED_INFO", "APPROVED", "REJECTED"];

export default function CancellationRecordPage() {
  const params = useParams<{ id?: string | string[] }>();
  return <AdminRecordGate kind="cancellation" param={params?.id} backHref="/admin/cancellations">{(id) => <Cancellation id={id} />}</AdminRecordGate>;
}

function Cancellation({ id }: { id: number }) {
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState<unknown>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Move | null>(null);
  const [message, setMessage] = useState("");
  const [note, setNote] = useState(""), [provider, setProvider] = useState(""), [bank, setBank] = useState(""), [reference, setReference] = useState("");
  const recordHref = useAdminHref();
  const { keep, drop } = useFinanceRetry();
  useNameThisRecord(data?.item.booking.property.title);

  const load = useCallback(async () => {
    setBusy(true);
    try { setData((await api.get<Data>(`/api/admin/cancellations/${id}`)).data); setFailed(null); } catch (error) { setFailed(error); } finally { setBusy(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  const work = async (job: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setWrong(null);
    try { await job(); setChosen(null); await load(); return true; } catch (error) { setWrong(keep(error, () => void work(job)) ? "Enter your finance code to go on." : reason(error)); setBusy(false); return false; }
  };
  const move = (status: Move) => work(() => api.patch(`/api/admin/cancellations/${id}`, { status, decisionNote: note.trim(), refundProvider: provider.trim(), refundReference: reference.trim(), actualBankCharges: Number(bank) || undefined }));

  if (!data) return failed ? <PageProblem what="cancellation" cause={failed} back={{ href: "/admin/cancellations", label: "Cancellations" }} onRetry={load} /> : <Waiting text="Opening the cancellation" />;
  const { item, payment, checks, refund } = data, { booking } = item, step = STEP[item.status] ?? "closed", percent = item.policyRefundPercent ?? 0, over = data.next.length === 0;
  const choose = (key: string) => {
    if (key === "REVIEWING") return void move("REVIEWING");
    setNote(""); setBank(""); setReference(""); setProvider(payment.method || item.refundProvider || ""); setWrong(null);
    setChosen(key as Move);
  };
  const stops: Partial<Record<Move, string | null>> = { APPROVED: checks.unused === false ? "The guest checked in, so the stay was used" : !payment.proved ? "The payment is not proved yet" : !item.policyEligible ? "The policy gives nothing back here" : refund <= 0 ? "There is nothing to give back" : null };
  // The two decisions people take most come first; refusing stays last.
  const choices = [...data.next].sort((a, b) => Number(Boolean(MOVES[b].main)) - Number(Boolean(MOVES[a].main))).map((key): Choice => ({ key, ...MOVES[key], ...(key === "REVIEWING" && step === "guest" ? { label: "Take it back to review", says: "Without waiting for the guest" } : {}), stop: stops[key] }));
  const ask = chosen && MOVES[chosen], ready = !chosen ? false : NOTED.includes(chosen) ? Boolean(note.trim()) : chosen === "REFUND_PENDING" ? Boolean(provider.trim()) : reference.trim().length >= 3;
  const nights = Math.max(1, Math.round((Date.parse(booking.checkOut) - Date.parse(booking.checkIn)) / 86_400_000)), stayValue = Number(booking.totalAmount);

  return (
    <div className={css.page}>
      <section className={css.card}>
        <RecordHead back="/admin/cancellations" title={booking.property.title} facts={[item.user.name || booking.guestName, item.bookingCode]} step={step} busy={busy} onAgain={() => void load()}
          dates={{ asked: item.createdAt, review: step === "review" ? item.reviewedAt : null, guest: item.reviewedAt, refund: item.approvedAt, refunded: item.refundedAt, refused: item.updatedAt }} />
        {!chosen && wrong && <p className={css.wrong} role="alert"><TriangleAlert aria-hidden />{wrong}</p>}
        <MoneyLine paid={payment.paid} percent={percent} refund={refund} charges={data.charges} currency="TZS" sent={step === "refunded"} />
        {Math.abs(stayValue - payment.paid) >= 1 && payment.paid > 0 && <p className={css.why}>The booking itself says {cash(stayValue)}. A refund always follows what the guest paid.</p>}
      </section>

      <div className={css.two}>
        <div>
          <section className={css.card}>
            <h2 className={css.title}>What we know</h2>
            <Ticks items={[
              { ok: checks.payment, yes: "Payment proved", no: "Payment not proved" }, { ok: checks.code, yes: "Code is this booking's", no: "Code does not match the booking" },
              { ok: checks.guest, yes: "Asked by the one who booked", no: "Asked from another account" }, { ok: checks.policy, yes: "Inside the policy", no: "Outside the policy" },
              { ok: checks.unused !== false, yes: "Stay not used", no: "The guest checked in" },
            ]} />
            <dl className={css.facts}>
              <div><dt>Stay</dt><dd>{day(booking.checkIn)} to {day(booking.checkOut)}, {nights} {nights === 1 ? "night" : "nights"}</dd></div>
              <div><dt>Place</dt><dd><Link href={recordHref("property", booking.property.id)}>{booking.property.title}</Link>{[booking.property.district, booking.property.regionName ?? booking.property.city].filter(Boolean).map((one) => `, ${one}`)}</dd></div>
              <div><dt>Guest</dt><dd>{[item.user.name || booking.guestName, item.user.phone || booking.guestPhone, item.user.email].filter(Boolean).join(" · ") || "No contact kept"}</dd></div>
              <div><dt>Payment</dt><dd>{[payment.method, payment.paidAt && day(payment.paidAt), payment.receipt && `receipt ${payment.receipt}`].filter(Boolean).join(" · ") || "Nothing kept"}{payment.reference && <code>{payment.reference}</code>}</dd></div>
              <div><dt>Policy</dt><dd>{plain(item.policyRule) ?? "Not kept"}</dd></div>
              {item.refundProvider && <div><dt>Refund by</dt><dd>{item.refundProvider}{item.refundReference && <code>{item.refundReference}</code>}</dd></div>}
              <div><dt>Booking</dt><dd>{booking.status === "CANCELED" ? "Closed" : "Still open"}{booking.code && `, code ${booking.code.status === "ACTIVE" ? "works" : "no longer works"}`}</dd></div>
              <div><dt>Asked</dt><dd>{time(item.createdAt)}</dd></div>
            </dl>
          </section>

          <section className={css.card}>
            <h2 className={css.title}>With the guest</h2>
            <ol className={css.talk}>
              {item.reason && <li><p>{item.reason}</p><time dateTime={item.createdAt}>Their reason, {time(item.createdAt)}</time></li>}
              {item.messages.map((one) => <li key={one.id} data-us={one.senderRole === "ADMIN" || undefined}><p>{one.body}</p><time dateTime={one.createdAt}>{one.senderRole === "ADMIN" ? "NoLSAF" : "Guest"}, {time(one.createdAt)}</time></li>)}
              {!item.reason && !item.messages.length && <li className={css.empty}>Nothing written yet</li>}
            </ol>
            {!over && (
              <form className={css.write} onSubmit={(event) => { event.preventDefault(); const body = message.trim(); if (body) void work(() => api.post(`/api/admin/cancellations/${id}/messages`, { body })).then((sent) => { if (sent) setMessage(""); }); }}>
                <textarea rows={1} maxLength={4000} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Write to the guest" aria-label="Message to the guest" />
                <button type="submit" disabled={busy || !message.trim()} aria-label="Send" title="Send">{busy ? <Loader2 className={css.turning} aria-hidden /> : <SendHorizontal aria-hidden />}</button>
              </form>
            )}
          </section>
        </div>
        <aside><Decide step={step} note={item.decisionNote} choices={busy ? choices.map((one) => ({ ...one, stop: one.stop ?? "One moment" })) : choices} onChoose={choose} /></aside>
      </div>

      {chosen && ask && (
        <Popup key={chosen} Icon={ask.Icon} title={ask.title} says={ask.tells} action={ask.action} hot={ask.hot} busy={busy} off={!ready} wrong={wrong} onClose={() => { drop(); setChosen(null); }} onSend={() => void move(chosen)}>
          {chosen === "APPROVED" && <p className={css.sum}><b>{cash(refund)}</b>{percent}% of {cash(payment.paid)}</p>}
          {NOTED.includes(chosen) && <label><span>{chosen === "NEED_INFO" ? "What do you need?" : chosen === "REJECTED" ? "Why is it refused?" : "Note for the guest"}</span><textarea autoFocus rows={3} maxLength={4000} value={note} onChange={(event) => setNote(event.target.value)} /></label>}
          {chosen === "REFUND_PENDING" && <><label><span>Goes back by</span><input autoFocus={!payment.method} readOnly={Boolean(payment.method)} value={provider} maxLength={80} onChange={(event) => setProvider(event.target.value)} placeholder="Bank, card or mobile money" /></label><label><span>Bank charge, if any (TSh)</span><input inputMode="decimal" value={bank} onChange={(event) => setBank(event.target.value.replace(/[^\d.]/g, ""))} /></label></>}
          {chosen === "REFUNDED" && <><p className={css.sum}><b>{cash(data.charges.netRefundAmount ?? refund)}</b>by {item.refundProvider}</p><RefundTo url={`/api/admin/cancellations/${id}/refund-to`} /><label><span>Provider reference</span><input autoFocus value={reference} maxLength={160} onChange={(event) => setReference(event.target.value)} /></label></>}
        </Popup>
      )}
    </div>
  );
}
