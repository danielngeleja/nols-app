"use client";

/**
 * What was done with an owner. Three ticks on top, the same ones an admin sees
 * on the visit request, then everything that happened, newest first. A tick is
 * only set by recording what happened; Visited needs a check-in at the property.
 */
import { useState } from "react";
import { Activity, CalendarClock, Check, FileText, Loader2, Mail, MapPin, MessageSquare, Phone, Send, UserRound } from "lucide-react";
import SalesDateTimeField from "@/components/sales/SalesDateTimeField";
import apiClient from "@/lib/apiClient";
import { CALL_RESULTS, eat, leadSteps, type LeadStepKey } from "@/lib/leadSteps";
import css from "./lead-activity.module.css";

type Entry = { id: number; type: string; description: string; fileUrl: string | null; createdAt: string; createdBy: { name: string | null; fullName: string | null } };
type Lead = { status: string; contactPhone: string | null; nextFollowUpAt: string | null; visit?: { verified: boolean; at: string } | null; activities: Entry[] };

const KINDS: Record<string, [string, typeof Phone]> = {
  CALL: ["Call", Phone], EMAIL: ["Email", Mail], MEETING: ["Meeting", UserRound], VISIT: ["Visit", MapPin], FOLLOW_UP: ["Follow-up", CalendarClock], DOCUMENT_RECEIVED: ["Document received", FileText],
  PROPOSAL_SENT: ["Proposal sent", Send], STATUS_CHANGED: ["Status changed", Activity], ADMIN_COMMENT: ["From NoLSAF", MessageSquare], NOTE: ["Note", MessageSquare],
};

export default function LeadActivity({ leadRef, lead, step, onStep, closed, onSaved }: { leadRef: string; lead: Lead; step: LeadStepKey | null; onStep: (step: LeadStepKey | null) => void; closed: boolean; onSaved: () => void }) {
  const [result, setResult] = useState<string>("");
  const [note, setNote] = useState(""), [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const chosen = CALL_RESULTS.find((r) => r.key === result), calling = step === "CALLED";
  const ready = calling ? Boolean(chosen) : note.trim().length >= 2;

  const tap = (key: LeadStepKey) => {
    setError("");
    if (key === "VISITED") {
      onStep(null);
      document.getElementById("visit-mode")?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.getElementById("visit-check-in")?.click();
    } else onStep(step === key ? null : key);
  };
  const save = async () => {
    const words = note.trim(), dated = when && (!calling || chosen?.when) ? new Date(when).toISOString() : null;
    setBusy(true); setError("");
    try {
      await apiClient.post(`/api/sales/leads/${leadRef}/activities`, {
        type: calling ? chosen!.type : "FOLLOW_UP", description: calling ? [chosen!.text, words].filter(Boolean).join(" ") : words,
        // Once spoken to, the first deadline is over; an unanswered call keeps it.
        ...(dated || chosen?.key !== "SILENT" || !calling ? { nextFollowUpAt: dated } : {}),
      });
      setResult(""); setNote(""); setWhen(""); onStep(null); onSaved();
    } catch (cause: any) { setError(cause?.response?.data?.error || "It was not saved. Try again."); }
    setBusy(false);
  };

  return (
    <section id="lead-activity" className={css.card} aria-labelledby="lead-activity-title">
      <header><h2 id="lead-activity-title">What was done with the owner</h2><p>NoLSAF sees these ticks</p></header>
      <div className={css.steps} role="group" aria-label="Tick what you have done">
        {leadSteps(lead).map((s) => (
          <button key={s.key} type="button" disabled={closed} aria-expanded={s.key === "VISITED" ? undefined : step === s.key} data-done={s.done || undefined} data-late={s.late || undefined} data-open={step === s.key || undefined} onClick={() => tap(s.key)}>
            <i aria-hidden>{s.done ? <Check /> : null}</i><span><b>{s.label}<span className={css.unseen}>{s.done ? ", done" : ", not done"}</span></b><small>{s.note}</small></span>
          </button>
        ))}
      </div>

      {step && step !== "VISITED" && !closed ? (
        <div className={css.panel}>
          {calling ? (
            <>
              <div className={css.ask}><h3>What did the owner say?</h3>{lead.contactPhone ? <a href={`tel:${lead.contactPhone.replace(/[^\d+]/g, "")}`}><Phone aria-hidden />{lead.contactPhone}</a> : null}</div>
              <div className={css.results} role="radiogroup" aria-label="What did the owner say?">{CALL_RESULTS.map((r) => <label key={r.key}><input type="radio" name="call-result" checked={result === r.key} onChange={() => setResult(r.key)} /><span>{r.label}</span></label>)}</div>
            </>
          ) : <div className={css.ask}><h3>What did you do or agree?</h3></div>}
          <textarea aria-label={calling ? "More about the call" : "What did you do or agree?"} rows={2} maxLength={2000} value={note} placeholder={calling ? "Anything to remember (optional)" : "Sent the price list on WhatsApp"} onChange={(e) => setNote(e.target.value)} />
          <div className={css.foot}>
            {!calling || chosen?.when ? <div className={css.when}><SalesDateTimeField label={calling ? chosen!.when! : "Next step"} value={when} onChangeAction={setWhen} /></div> : null}
            <button type="button" disabled={!ready || busy} onClick={() => void save()}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}Save</button>
          </div>
          {error ? <p role="alert">{error}</p> : null}
        </div>
      ) : null}

      {lead.activities.length ? (
        <ol className={css.line}>{lead.activities.map((a) => {
          const [label, Icon] = KINDS[a.type] ?? KINDS.NOTE;
          return (
            <li key={a.id}>
              <i aria-hidden><Icon /></i>
              <div><p><b>{label}</b><time dateTime={a.createdAt}>{eat(a.createdAt)}</time></p><p>{a.description}</p><small>{a.createdBy.fullName || a.createdBy.name || "NoLSAF"}{a.fileUrl ? <a href={a.fileUrl} target="_blank" rel="noreferrer"><FileText aria-hidden />Document</a> : null}</small></div>
            </li>
          );
        })}</ol>
      ) : <p className={css.none}>Nothing recorded yet</p>}
    </section>
  );
}
