"use client";

// One event booking for the client and for NoLSAF. The owner's pages are in OwnerEventHire.tsx.

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, FileText, LockKeyhole, RefreshCw, Upload } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { tsh } from "./eventHireTypes";
import s from "./event-workspace.module.css";
type Audience = "owner" | "customer" | "admin" | "sales";
type Evidence = {
  reference: string;
  kind: string;
  createdAt: string;
  own: boolean;
};
type Transfer = {
  reference: string;
  kind: string;
  amount: number;
  status: string;
  paidAt?: string;
  sourceId?: number;
  payeeUserId?: number;
};
type Claim = {
  reference: string;
  version: number;
  status: string;
  description: string;
  requestedAmount: number;
  award?: number;
  decisionReason?: string;
  clientResponse?: string;
  responseDueAt: string;
  evidence: {
    reference: string;
    kind: string;
  }[];
  items: {
    description: string;
    cost: number;
    depreciationPercent: number;
  }[];
};
export type Booking = {
  reference: string;
  version: number;
  status: string;
  propertyTitle: string;
  organizer?: string;
  ownerContact?:{name?:string;fullName?:string;phone?:string;email?:string};
  clientContact?:{name?:string;fullName?:string;phone?:string;email?:string};
  paymentReference?:string;
  providerTransactionId?:string;
  startsAt: string;
  endsAt: string;
  people: number;
  eventType: string;
  total: number;
  ownerDue?: number;
  deposit: number;
  fee?: number;
  paidAt?: string;
  checkoutStatus: string;
  checkoutExpiresAt: string;
  ownerCompletedAt?: string;
  clientCompletedAt?: string;
  completedAt?: string;
  cancellationRequestedAt?: string;
  cancellationReason?: string;
  claimDeadline: string;
  depositStatus: string;
  payoutStatus: string;
  claims: Claim[];
  evidence: Evidence[];
  transfers: Transfer[];
  venueRef?: string;
  entries?: {
    kind: string;
    amount: number;
    createdAt: string;
  }[];
  history?: {
    action: string;
    createdAt: string;
    details?: {
      note?: string;
    };
  }[];
};
const names: Record<string, string> = {
  CONFIRMED: "Confirmed",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  PAYMENT_PENDING: "Payment pending",
  PAYMENT_REVIEW: "Payment review",
  EXPIRED: "Expired",
  HELD: "Held by NoLSAF",
  UNPAID: "Not collected",
  REVIEW: "Awaiting review",
  APPROVED: "Approved for release",
  PAID: "Paid",
  DISPUTED: "Disputed",
  SETTLED: "Settled",
  REFUND_REVIEW: "Refund review",
  ON_HOLD: "On hold",
  NONE: "No deposit",
  OWNER_PAYOUT: "Venue earnings",
  DAMAGE_AWARD: "Damage award",
  DEPOSIT_REFUND: "Deposit refund",
  CANCELLATION_REFUND: "Cancellation refund",
  STATUS_UNKNOWN: "Provider status under review",
  PROCESSING: "Provider processing",
  SUCCEEDED: "Payment verified",
  FAILED: "Payment declined",
  INITIATING: "Starting checkout",
  CREATED: "Awaiting checkout",
  AWAITING_CLIENT: "Awaiting client response",
  RESOLVED: "Resolved"
};
export const text = (v: string) => v.startsWith("EXTRA_REFUND_") ? "Additional payment refund" : names[v] || v.toLowerCase().replace(/_/g, " ");
const when = (v: string) => new Date(v).toLocaleString("en-GB", {
  timeZone: "Africa/Dar_es_Salaam",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit"
});
const message = (error: any) => error?.response?.data?.error || "Could not complete this action. Please refresh and try again.";
export function BookingDetails({
  booking: b,
  audience,
  base,
  busy,
  onAction,
  onReload
}: {
  booking: Booking;
  audience: Audience;
  base: string;
  busy: boolean;
  onAction: (a: string, p?: Record<string, unknown>) => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const [note, setNote] = useState(""),
    [review,setReview]=useState({version:b.version,attested:false,clientNotified:false}),
    [award, setAward] = useState(0),
    [error, setError] = useState("");
  const attested=review.version===b.version&&review.attested;
  const clientNotified=review.version===b.version&&review.clientNotified;
  const changeReview=(patch:{attested?:boolean;clientNotified?:boolean})=>setReview(previous=>({...((previous.version===b.version)?previous:{version:b.version,attested:false,clientNotified:false}),...patch}));
  const setAttested=(value:boolean)=>changeReview({attested:value});
  const setClientNotified=(value:boolean)=>changeReview({clientNotified:value});
  const ended = new Date(b.endsAt) <= new Date(),
    active = ["CONFIRMED", "COMPLETED"].includes(b.status),
    claim = b.claims[0];
  const doAction = (action: string, p: Record<string, unknown> = {}) => onAction(action, {
    ...(note.trim() ? {
      note: note.trim()
    } : {}),
    ...(audience === "admin" ? {
      attested
    } : {}),
    ...p
  });
  return <div className={s.detailBody}>
    <div className={s.bookingFacts}><span className={s.badge}>{text(b.status)}</span><span>{when(b.startsAt)} to {when(b.endsAt)}</span><span>{b.people} guests</span>{b.organizer && <span>{b.organizer}</span>}</div>
    {b.paidAt&&audience!=="sales"&&<Link className={s.textLink} href={`${audience==="owner"?"/owner/properties/events":audience==="admin"?"/admin/event-hire":"/account/event-requests"}/payments/${encodeURIComponent(b.reference)}`} target="_blank" rel="noopener noreferrer"><FileText size={14}/>Print payment confirmation<ArrowRight size={13}/></Link>}
    {audience==="admin"&&b.paymentReference&&<p className={s.help}>Provider payment reference: {b.paymentReference}{b.providerTransactionId?` · Transaction: ${b.providerTransactionId}`:" · No verified collection yet"}</p>}
    {audience==="admin"&&(b.ownerContact||b.clientContact)&&<div className={s.moneyBreakdown}>{[{label:"Owner contact",person:b.ownerContact},{label:"Client contact",person:b.clientContact}].map(({label,person})=><div key={label}><span>{label}</span><strong>{person?.fullName||person?.name||"NoLSAF account"}</strong><small>{person?.phone||person?.email||"No verified contact available"}</small></div>)}</div>}
    <div className={s.moneyBreakdown}><div><span>{audience === "customer" ? (b.paidAt ? "You paid" : "Total") : "Client total"}</span><strong>{tsh(b.total)}</strong><small>{b.paidAt ? `Payment verified ${when(b.paidAt)}` : text(b.checkoutStatus)}</small></div><div><span>Refundable security deposit</span><strong>{tsh(b.deposit)}</strong><small>{text(b.depositStatus)}</small></div>{b.ownerDue !== undefined && <div><span>Venue earnings after fees</span><strong>{tsh(b.ownerDue)}</strong><small>{text(b.payoutStatus)}</small></div>}</div>
    <p className={s.help}>Condition claims can be submitted within 48 hours after the event ends, by {when(b.claimDeadline)}. A disputed deposit stays on hold for independent review.</p>
    {b.cancellationRequestedAt && <p className={s.warning}>Cancellation or service review requested: {b.cancellationReason}. Settlement is on hold.</p>}
    {b.venueRef && audience === "owner" && <Link className={s.textLink} href={`/owner/properties/${encodeURIComponent(b.venueRef)}/events`}><LockKeyhole size={13} />Approved venue details</Link>}
    {audience !== "sales" && active && <div className={s.bookingActions}>{ended && <button className={s.primary} disabled={busy || (audience === "owner" ? Boolean(b.ownerCompletedAt) : audience === "customer" ? Boolean(b.clientCompletedAt) : !attested || note.trim().length < 12)} onClick={() => void doAction("COMPLETE")}>{audience === "admin" ? "Confirm completion review" : "Confirm event completed"}</button>}</div>}
    {audience !== "sales" && <label className={s.field}><span>{audience === "admin" ? "Review notes" : "Cancellation or service concern"}</span><textarea value={note} onChange={e => setNote(e.target.value)} maxLength={2000} placeholder={audience === "admin" ? "Record the evidence checked and reasons for this decision." : "Describe why this event needs NoLSAF's review."} /></label>}
    {audience === "admin" && <label className={s.checkbox}><input type="checkbox" checked={attested} onChange={e => setAttested(e.target.checked)} />I independently reviewed the booking and supporting evidence.</label>}
    {active && ["owner", "customer"].includes(audience) && !b.transfers.some(t => !t.kind.startsWith("EXTRA_REFUND_")) && <button className={s.secondary} disabled={busy || note.trim().length < 12 || Boolean(b.cancellationRequestedAt)} onClick={() => void doAction("REQUEST_CANCEL")}>Request cancellation / service review</button>}
    {audience === "admin" && b.paidAt && <div className={s.bookingActions}><button className={s.danger} disabled={busy || !attested || note.trim().length < 12 || b.transfers.some(t => t.kind !== "CANCELLATION_REFUND" && !t.kind.startsWith("EXTRA_REFUND_"))} onClick={() => void doAction("CANCEL_AND_REFUND")}>Cancel and prepare full refund</button>{b.cancellationRequestedAt && !b.status.includes("CANCELLED") && <button className={s.secondary} disabled={busy || !attested || note.trim().length < 12} onClick={() => void doAction("KEEP_BOOKING")}>Close cancellation review; keep booking</button>}</div>}
    <section className={s.subsection}><h3>Condition evidence</h3><p className={s.help}>Before photos must be recorded before the event starts. Evidence is private to this booking's parties and NoLSAF reviewers.</p><div className={s.evidenceList}>{b.evidence.map(e => <a key={e.reference} href={`${base}/bookings/${b.reference}/evidence/${e.reference}`} target="_blank" rel="noopener noreferrer"><FileText size={16} /><span>{text(e.kind)} photo<small>{when(e.createdAt)}{e.own ? " · uploaded by you" : ""}</small></span><ArrowRight size={13} /></a>)}</div>
      {["owner", "customer"].includes(audience) && active && !b.transfers.some(t => !t.kind.startsWith("EXTRA_REFUND_")) && <EvidenceUpload booking={b} base={base} onReload={onReload} />}
    </section>
    {claim && <section className={s.subsection}><div className={s.panelHeading}><h3>Damage claim</h3><span className={s.badge}>{text(claim.status)}</span></div><p>{claim.description}</p><ul className={s.claimItems}>{claim.items.map((item, i) => <li key={i}><span>{item.description}<small>{item.depreciationPercent}% depreciation</small></span><strong>{tsh(item.cost)}</strong></li>)}</ul><p className={s.help}>Requested deduction: {tsh(claim.requestedAmount)}. Client response due {when(claim.responseDueAt)}.</p>{claim.clientResponse && <blockquote className={s.response}>{claim.clientResponse}</blockquote>}{claim.status === "RESOLVED" && <p className={s.notice}>Awarded deduction: {tsh(claim.award || 0)}. {claim.decisionReason}</p>}
      {audience === "customer" && claim.status !== "RESOLVED" && <ClaimResponse booking={b} base={base} onReload={onReload} />}
      {audience==="admin"&&claim.status!=="RESOLVED"&&!claim.clientResponse&&<label className={s.checkbox}><input type="checkbox" checked={clientNotified} onChange={e=>setClientNotified(e.target.checked)}/>I verified that the client received notice and had the full response window.</label>}
      {audience === "admin" && claim.status !== "RESOLVED" && <div className={s.reviewAward}><label className={s.field}><span>Evidence-based award (TSh)</span><input type="number" min={0} max={Math.min(b.deposit, claim.requestedAmount)} value={award} onChange={e => setAward(Number(e.target.value))} /></label><button className={s.primary} disabled={busy || !attested || note.trim().length < 12||(!claim.clientResponse&&!clientNotified)} onClick={() => void doAction("RESOLVE_CLAIM", {
      ...(clientNotified?{clientNotified:true}:{}),
          award,
          claimVersion: claim.version
        })}>Resolve deposit claim</button></div>}
    </section>}
    <section className={s.subsection}><h3>{audience === "customer" ? "Refunds" : "Refunds & payouts"}</h3>{(audience === "customer" ? b.transfers.length === 0 : !b.transfers.some(t => !t.kind.startsWith("EXTRA_REFUND_"))) ? <p className={s.help}>{audience === "customer" ? "No refunds have been recorded for this booking." : "Settlement is prepared after completion and the claim window, once any dispute or cancellation review is resolved."}</p> : <div className={s.transferList}>{b.transfers.map(t => <div key={t.reference}><span><strong>{text(t.kind)}</strong><small>{text(t.status)}{t.paidAt ? ` · ${when(t.paidAt)}` : ""}</small></span><strong>{tsh(t.amount)}</strong>{audience === "admin" && t.status === "REVIEW" && <button className={s.secondary} disabled={busy || !attested || note.trim().length < 12} onClick={() => void doAction("APPROVE_TRANSFER", {
            transferRef: t.reference
          })}>Approve entitlement</button>}{audience === "admin" && t.status === "APPROVED" && <Link href={`/admin/disbursements?sourceType=EVENT_HIRE&sourceId=${t.sourceId}`} className={s.textLink}>Release through finance<ArrowRight size={13} /></Link>}</div>)}</div>}</section>
    {b.entries && <details className={s.history}><summary>Financial journal & activity</summary><ul>{b.entries.map((e, i) => <li key={i}><span>{text(e.kind)} · {when(e.createdAt)}</span><strong>{tsh(e.amount)}</strong></li>)}</ul><ol>{b.history?.map((h, i) => <li key={i}>{text(h.action)} · {when(h.createdAt)}{h.details?.note ? ` · ${h.details.note}` : ""}</li>)}</ol></details>}
    {error && <p className={s.error} role="alert">{error}</p>}
    <button className={s.textLink} disabled={busy} onClick={() => {
      setError("");
      void onReload().catch(e => setError(message(e)));
    }}><RefreshCw size={13} />Refresh booking</button>
  </div>;
}
function EvidenceUpload({
  booking: b,
  base,
  onReload
}: {
  booking: Booking;
  base: string;
  onReload: () => Promise<void>;
}) {
  const [kind, setKind] = useState(new Date() < new Date(b.startsAt) ? "BEFORE" : new Date() >= new Date(b.endsAt) ? "AFTER" : "OTHER"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return <div className={s.upload}><label><span className={s.srOnly}>Evidence category</span><select value={kind} onChange={e => setKind(e.target.value)}><option value="BEFORE">Before the event</option><option value="AFTER">After the event</option><option value="RECEIPT">Repair receipt / quotation</option><option value="OTHER">Supporting evidence</option></select></label><label className={s.secondary}><Upload size={14} />{busy ? "Uploading privately…" : "Upload condition photo"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className={s.srOnly} onChange={async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        setBusy(true);
        setError("");
        try {
          const body = new FormData();
          body.append("kind", kind);
          body.append("file", file);
          await apiClient.post(`${base}/bookings/${b.reference}/evidence`, body);
          await onReload();
        } catch (cause) {
          setError(message(cause));
        } finally {
          setBusy(false);
          e.target.value = "";
        }
      }} /></label>{error && <p className={s.error} role="alert">{error}</p>}</div>;
}
function ClaimResponse({
  booking: b,
  base,
  onReload
}: {
  booking: Booking;
  base: string;
  onReload: () => Promise<void>;
}) {
  const [response, setResponse] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return <form className={s.claimForm} onSubmit={async e => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await apiClient.post(`${base}/bookings/${b.reference}/respond`, {
        version: b.claims[0].version,
        response,
        evidence: b.evidence.filter(x => x.own).map(x => ({
          reference: x.reference,
          kind: x.kind
        }))
      });
      await onReload();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }}><label className={s.field}><span>Your response to the claim</span><textarea minLength={10} maxLength={2000} required value={response} onChange={e => setResponse(e.target.value)} placeholder="Explain what you agree or disagree with. Upload supporting evidence above." /></label>{error && <p className={s.error} role="alert">{error}</p>}<button className={s.primary} disabled={busy}>Send response for NoLSAF review</button></form>;
}
