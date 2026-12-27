"use client";

import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Building2, CheckCircle2, ChevronDown, Clock3, FileSearch, Globe, History, Info, Loader2, Mail, Phone, ShieldCheck, Smartphone, Workflow } from "lucide-react";
import { useId, useRef, useState } from "react";
import api from "@/lib/apiClient";
import styles from "./OperatorSupportContext.module.css";

export type OperatorSupportDetails = {
  requestId: number; topic: string; receivedAt: string; channel: string; channelEvidence: string;
  sender: { userId: number; agentId: number; name: string | null; email: string | null; phone: string | null; company: string | null; status: string };
  reference: string | null; referenceVerified: boolean;
  booking: { code: string; title: string; status: string; paymentStatus: string; payoutStatus: string | null; currency: string; guestPayment: number; operatorPayout: number; openCases: number } | null;
  flags: { key: string; label: string; tone: string }[]; actions: { label: string; href: string }[]; boundary: string;
  history?: { action: string; actorId: number | null; createdAt: string }[];
};
const human = (value: string) => value.replace(/_/g, " ").toLowerCase();
function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? `${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }).format(date)} EAT` : "Time not recorded";
}
function money(value: number, currency: string) {
  if (!Number.isFinite(value)) return "Not recorded";
  try { return new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 2 }).format(value); }
  catch { return `${currency} ${value.toLocaleString("en-GB")}`; }
}
export function OperatorSupportContext({ context, conversationId, onChanged }: { context: OperatorSupportDetails; conversationId: number; onChanged: () => void }) {
  const [escalating, setEscalating] = useState(false), [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const submitting = useRef(false), reasonId = useId();
  const Channel = context.channel === "partners_app" ? Smartphone : Globe;
  const channelLabel = context.channel === "partners_app" ? "Partners app" : context.channel === "web" ? "Web" : "Origin unknown";
  const initials = (context.sender.name || context.sender.company || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join("").toUpperCase();
  const active = context.sender.status === "ACTIVE";
  async function escalate() {
    if (reason.trim().length < 5 || submitting.current) return;
    submitting.current = true; setBusy(true); setError(null);
    try {
      await api.post(`/api/admin/chatbot/conversations/${conversationId}/support-escalate`, { reason: reason.trim() });
      setReason(""); setEscalating(false); onChanged();
    } catch (failure: any) { setError(failure?.response?.data?.error || "Escalation could not be confirmed. Refresh before retrying."); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <section aria-label={`Operator support request ${context.requestId}`} className={styles.panel}>
    <header className={styles.head}>
      <div className={styles.eyebrow}><span><ShieldCheck size={14} aria-hidden/>Operator support</span><span className={styles.requestId}>#{context.requestId}</span></div>
      <h3>{context.topic}</h3>
      <div className={styles.meta}><details className={styles.origin}>
        <summary><Channel size={13} aria-hidden/>{channelLabel}<Info size={12} aria-hidden/><span className="sr-only"> — About request origin</span></summary>
        <p>{context.channel === "unknown" ? "The original request did not record whether it came from the app or website." : "Origin is reported by the client. The sender’s account is verified separately; this does not verify the device."}</p>
      </details>
      <p className={styles.received}><Clock3 size={11} aria-hidden/>{dateLabel(context.receivedAt)}</p></div>
    </header>
    <div className={styles.body}>
      <div className={styles.identity}>
        <div className={styles.person}><span aria-hidden className={styles.avatar}>{initials}</span><div className={styles.name}><p>{context.sender.name || "Name not recorded"}</p></div><span className={`${styles.status} ${active ? "" : styles.inactive}`}><i aria-hidden/>{human(context.sender.status)}</span></div>
        <p className={styles.company}><Building2 size={14} aria-hidden/>{context.sender.company || "Company not recorded"}</p>
        <p className={styles.ids}>User #{context.sender.userId} · Operator #{context.sender.agentId}</p>
      <div className={styles.contacts}>
        <div className={styles.contact}><Mail size={14} aria-hidden/>{context.sender.email ? <a href={`mailto:${encodeURIComponent(context.sender.email)}`}>{context.sender.email}</a> : <span>Email not recorded</span>}</div>
        <div className={styles.contact}><Phone size={14} aria-hidden/>{context.sender.phone ? <a href={`tel:${context.sender.phone.replace(/[^+\d]/g, "")}`}>{context.sender.phone}</a> : <span>Phone not recorded</span>}</div>
      </div>
      </div>
      <section className={styles.block} aria-label="Linked record">
        <h4><FileSearch size={14} aria-hidden/>Linked record</h4>
        {context.reference ? <div className={styles.reference}><p>{context.reference}</p><p className={`${styles.match} ${context.referenceVerified ? "" : styles.unmatched}`}>{context.referenceVerified ? <CheckCircle2 size={12} aria-hidden/> : <AlertTriangle size={12} aria-hidden/>}{context.referenceVerified ? "Matched to this operator’s booking" : "Reference not matched to this operator"}</p></div> : <p className={styles.muted}>No booking or payout reference supplied.</p>}
        {context.booking ? <div className={styles.booking}><p>{context.booking.title}</p><p className={styles.muted}>{context.booking.code}</p><dl className={styles.facts}>{[["Booking", human(context.booking.status)], ["Guest payment", human(context.booking.paymentStatus)], ["Payout", context.booking.payoutStatus ? human(context.booking.payoutStatus) : "Not recorded"], ["Guest amount", money(context.booking.guestPayment, context.booking.currency)], ["Operator amount", money(context.booking.operatorPayout, context.booking.currency)], ["Open cases", String(context.booking.openCases)]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></div> : null}
      </section>
      <section className={styles.block} aria-label="Review signals">
        <h4><AlertTriangle size={14} aria-hidden/>Review signals</h4>
        {context.flags.length ? context.flags.map(flag => <div key={flag.key} className={`${styles.flag} ${flag.tone === "info" ? styles.infoFlag : ""}`}>{flag.tone === "info" ? <Info size={13} aria-hidden/> : <AlertTriangle size={13} aria-hidden/>}<span>{flag.label}</span></div>) : <p className={styles.muted}>No review flags on the linked records. This is not a fraud clearance.</p>}
      </section>
      <section className={styles.block} aria-label="Action centre">
        <h4><Workflow size={14} aria-hidden/>Action centre</h4>
        <div className={styles.actions}>{context.actions.map(action => <Link key={action.href} href={action.href} className={styles.action}><span>{action.label}</span><ArrowUpRight size={13} aria-hidden/></Link>)}</div>
        <button type="button" disabled={busy} aria-expanded={escalating} aria-controls={reasonId} onClick={() => setEscalating(value => !value)} className={styles.escalate}>Escalate for team review<ChevronDown size={13} className={escalating ? styles.rotated : undefined} aria-hidden/></button>
        {escalating ? <div id={reasonId} className={styles.form}><label>Reason for escalation<textarea autoFocus disabled={busy} value={reason} onChange={event => setReason(event.target.value)} maxLength={1000} rows={3} placeholder="What needs the team’s attention?"/></label><div className={styles.formFooter}><span>{reason.length}/1,000</span><button type="button" disabled={busy || reason.trim().length < 5} onClick={() => void escalate()}>{busy ? <Loader2 size={12} className="motion-safe:animate-spin" aria-hidden/> : null}{busy ? "Saving…" : "Confirm escalation"}</button></div></div> : null}
        {error ? <p role="alert" className={styles.error}>{error}</p> : null}<p className={styles.boundary}>{context.boundary}</p>
      </section>
    </div>
    {context.history?.length ? <details className={styles.history}><summary><span><History size={13} aria-hidden/>Handling history · {context.history.length}</span><ChevronDown size={13} aria-hidden/></summary><ol>{context.history.map((event, index) => <li key={`${event.createdAt}:${index}`}><p>{human(event.action.replace("OPERATOR_SUPPORT_", ""))} · {event.actorId ? `User #${event.actorId}` : "System"}</p><p>{dateLabel(event.createdAt)}</p></li>)}</ol></details> : null}
  </section>;
}
