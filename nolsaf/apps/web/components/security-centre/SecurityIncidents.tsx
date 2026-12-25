"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Ban, CheckCircle2, KeyRound, Landmark, LogOut, MessageSquareOff, ShieldCheck, Unlock } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { Empty, ErrorNote, Loading, Panel, Segments, btn, field } from "@/components/events/admin/ui";
import ActionDialog from "./ActionDialog";
import TransactionHistory, { type RecordLink } from "./TransactionHistory";
import CallbackReview, { type ReviewEntry } from "./CallbackReview";
import CenterModal from "./CenterModal";
import IncidentTimeline, { type Timeline } from "./IncidentTimeline";
import {
  SEVERITY_STYLE,
  STATUS_LABEL,
  ago,
  apiError,
  autoResponseText,
  eat,
  useOnSecurityRefresh,
  useSecurity,
  type IncidentRow,
  type Severity,
} from "./securityApi";

type Detail = {
  incident: IncidentRow & {
    summary: Record<string, unknown> | null;
    note: string | null;
    acknowledgedBy: string | null;
    acknowledgedAt: string | null;
    resolvedBy: string | null;
    resolvedAt: string | null;
    investigation?: ReviewEntry[];
    linkedRecord?: RecordLink | null;
    subjectKey: string | null;
  };
  rule: { key: string; title: string; watches: string; enforce: string | null; mode: string } | null;
  timeline?: Timeline | null;
  audits: Array<{ id: string; action: string; actorId: number | null; actorRole: string | null; entity: string; ip: string | null; ua: string | null; createdAt: string }>;
};

type Dialog =
  | { kind: "investigate"; action: "NOTE" | "ESCALATE" }
  | { kind: "ack" }
  | { kind: "resolve"; resolution: "RESOLVED" | "FALSE_POSITIVE" }
  | { kind: "block"; target: string }
  | { kind: "signout"; userId: number }
  | { kind: "unlock"; userId: number }
  | { kind: "sms"; target: string }
  | { kind: "forceReset"; userId: number }
  | { kind: "hold"; userId: number }
  | null;

export function SeverityBadge({ s }: { s: Severity }) {
  return <span className={`inline-flex h-6 min-w-[2.25rem] items-center justify-center rounded-md border border-solid px-1.5 text-[11px] font-bold ${SEVERITY_STYLE[s]}`}>{s}</span>;
}

const LABELS: Record<string, string> = { ip: "IP", lastIp: "Last IP", userAgent: "Device", userId: "Account" };
const humanize = (k: string) => LABELS[k] ?? k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).replace(/\bIp\b/, "IP");

function SummaryValue({ v }: { v: unknown }) {
  if (v == null || v === "") return <span className="text-neutral-400">none</span>;
  if (Array.isArray(v)) {
    if (!v.length) return <span className="text-neutral-400">none</span>;
    return (
      <ul className="m-0 list-none space-y-1 p-0">
        {v.slice(0, 30).map((x, i) => (
          <li key={i} className="break-all rounded bg-neutral-50 px-2 py-1 font-mono text-[11.5px] text-neutral-800">
            {typeof x === "object" ? Object.entries(x as Record<string, unknown>).map(([k, val]) => `${k}: ${/At$|^at$/.test(k) ? eat(String(val)) : String(val ?? "")}`).join(" · ") : String(x)}
          </li>
        ))}
      </ul>
    );
  }
  if (typeof v === "object") return <span className="break-all font-mono text-[11.5px]">{JSON.stringify(v)}</span>;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return <>{eat(v)}</>;
  return <span className="break-all">{String(v)}</span>;
}

export default function SecurityIncidents() {
  const router = useRouter();
  const params = useSearchParams();
  const { access } = useSecurity();
  const queue = params.get("queue");
  const status = queue === "escalated" || queue === "closed" ? queue : "open";
  const severity = (params.get("severity") || "") as Severity | "";
  const openRef = params.get("incident");
  const [rows, setRows] = useState<IncidentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [minutes, setMinutes] = useState(60);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await apiClient.get("/api/admin/security/incidents", { params: { status, ...(severity ? { severity } : {}) } });
      setRows(r.data.incidents);
    } catch (err) {
      setError(apiError(err, "Incidents could not load."));
    }
  }, [status, severity]);
  useEffect(() => void load(), [load]);
  useOnSecurityRefresh(load);

  const loadDetail = useCallback(async (ref: string) => {
    setDetail(null);
    setDetailError(null);
    try {
      const r = await apiClient.get(`/api/admin/security/incidents/${encodeURIComponent(ref)}`);
      setDetail(r.data);
    } catch (err) {
      setDetailError(apiError(err, "This incident could not load."));
    }
  }, []);
  useEffect(() => {
    if (openRef) void loadDetail(openRef);
  }, [openRef, loadDetail]);

  const setQuery = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    router.replace(`/admin/security${q.toString() ? `?${q}` : ""}`, { scroll: false });
  };
  const close = () => {
    setDetail(null);
    setQuery({ incident: null, view: null });
  };

  const counts = useMemo(() => {
    const c = { P1: 0, P2: 0, P3: 0 };
    for (const r of rows ?? []) c[r.severity]++;
    return c;
  }, [rows]);

  const inc = detail?.incident.ref === openRef ? detail?.incident : undefined;
  const review = inc?.ruleKey === "R9";
  const escalated = inc?.investigation?.some(entry => entry.action === "SECURITY_INCIDENT_ESCALATED");
  const classification = inc?.summary?.classification;
  const reviewTitle = typeof classification === "string" ? classification : "Callback review";
  const channel = [inc?.summary?.provider, inc?.summary?.channel].filter((item,i,all) => typeof item === "string" && all.indexOf(item) === i).join(" · ");

  const transaction = params.get("view") === "transaction" ? inc?.linkedRecord : null;
  const closed = inc?.status === "RESOLVED" || inc?.status === "FALSE_POSITIVE";
  const userId = inc?.subjectType === "user" && inc.subjectKey ? Number(inc.subjectKey.split(":")[1]) : null;
  const ip = inc?.subjectType === "ip" ? inc.subjectKey : (inc?.summary?.ip as string | undefined) ?? null;
  const prefix = inc?.subjectType === "prefix" ? inc.subjectKey : null;

  const post = (path: string, body: Record<string, unknown>) => apiClient.post(`/api/admin/security${path}`, body);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segments
          label="Incident status"
          value={status}
          onChange={(v) => setQuery({ queue: v === "open" ? null : v })}
          items={[
            { key: "open", label: "Open queue", count: status === "open" ? rows?.length ?? null : undefined, warm: true },
            { key: "escalated", label: "Escalated" },
            { key: "closed", label: "Closed" },
          ]}
        />
        <Segments
          label="Severity"
          value={severity || "all"}
          onChange={(v) => setQuery({ severity: v === "all" ? null : v })}
          items={[
            { key: "all", label: "All" },
            { key: "P1", label: "P1 act now", count: status === "open" && !severity ? counts.P1 : undefined, warm: true },
            { key: "P2", label: "P2 today", count: status === "open" && !severity ? counts.P2 : undefined },
            { key: "P3", label: "P3 review", count: status === "open" && !severity ? counts.P3 : undefined },
          ]}
        />
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}
      <Panel flush>
        {!rows ? (
          <Loading>Loading incidents</Loading>
        ) : !rows.length ? (
          <Empty icon={<ShieldCheck className="h-5 w-5" />} title={status === "open" ? "Nothing needs a human right now" : status === "escalated" ? "No callbacks awaiting escalation review" : "No closed incidents yet"}>
            Rules keep watching on the server whether or not this page is open.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] border-collapse text-left text-[12.5px]">
              <thead className="bg-neutral-50 text-[11px] text-neutral-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Severity</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Rule</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Subject</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 text-right font-semibold">Events</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Last seen</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">State</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.ref} onClick={() => setQuery({ incident: r.ref, view: null })} className="cursor-pointer border-0 border-t border-solid border-neutral-100 hover:bg-[#02665e]/[0.04]">
                    <td className="px-3 py-2"><SeverityBadge s={r.severity} /></td>
                    <td className="px-3 py-2">
                      <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] font-semibold text-neutral-900 hover:text-teal-800 hover:underline" onClick={(e) => { e.stopPropagation(); setQuery({ incident: r.ref, view: null }); }}>
                        {r.ruleKey === "R9" && r.subjectLabel.includes(" · ") ? r.subjectLabel.split(" · ").at(-1) : r.ruleTitle}
                      </button>
                      <p className="m-0 text-[11px] text-neutral-500">{r.ruleKey}{r.autoResponse ? " · automatic response taken" : ""}</p>
                    </td>
                    <td className="max-w-[16rem] truncate px-3 py-2 text-[12px] text-neutral-700" title={r.subjectLabel}>{r.ruleKey === "R9" && r.subjectLabel.includes(" · ") ? r.subjectLabel.split(" · ").slice(0,-1).join(" · ") : r.subjectLabel}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.eventCount}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-neutral-600" title={eat(r.lastSeenAt)}>{ago(r.lastSeenAt)}</td>
                    <td className="px-3 py-2 text-neutral-700">{r.escalated ? <strong className="text-amber-800">Escalated</strong> : STATUS_LABEL[r.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <CenterModal
        open={Boolean(openRef)}
        onClose={close}
        locked={Boolean(dialog)}
        review={review}
        kicker={review && inc ? (channel || inc.subjectLabel) + " · " + inc.ref : inc ? `${inc.ruleKey} · ${inc.ref}` : "Incident"}
        title={transaction ? "Transaction history" : review ? reviewTitle : inc?.ruleTitle ?? "Loading"}
        status={
          inc && (
            <>
              <SeverityBadge s={inc.severity} />
              {review ? <><span className="text-xs font-semibold text-slate-700">{!closed && escalated ? "Escalated" : STATUS_LABEL[inc.status]} · {detail?.rule?.mode ?? "Unknown mode"}</span>{!transaction && <button type="button" className="ml-auto cursor-pointer border-0 bg-transparent text-xs font-semibold text-teal-800 hover:underline" onClick={() => void loadDetail(inc.ref)}>Refresh evidence</button>}</> : <>
              <span className="rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-white">{STATUS_LABEL[inc.status]}</span>
              {detail?.rule && <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] text-white/80">Rule mode {detail.rule.mode}</span>}
              </>}
            </>
          )
        }
        footer={
          inc && !closed && !transaction && (!review || access?.canAct) ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {inc.status === "OPEN" && <button type="button" className={btn} onClick={() => setDialog({ kind: "ack" })}>Acknowledge</button>}
              {review && <button type="button" className={btn} onClick={() => setDialog({ kind: "investigate", action: "NOTE" })}>Add note</button>}
              {review && !escalated && <button type="button" className={btn} onClick={() => setDialog({ kind: "investigate", action: "ESCALATE" })}>Escalate</button>}
              <button type="button" className={btn} onClick={() => setDialog({ kind: "resolve", resolution: "FALSE_POSITIVE" })}>False positive</button>
              <button type="button" className={`${btn} !border-[#02665e] !bg-[#02665e] !text-white hover:!bg-[#014f49]`} onClick={() => setDialog({ kind: "resolve", resolution: "RESOLVED" })}>
                <CheckCircle2 className="h-4 w-4" />Resolve
              </button>
            </div>
          ) : undefined
        }
      >
        {detailError ? (
          <ErrorNote>{detailError}</ErrorNote>
        ) : !detail || !inc ? (
          <Loading>Loading evidence</Loading>
        ) : transaction ? (
          <TransactionHistory key={inc.ref} incident={inc.ref} target={transaction} back={() => setQuery({ view: null })} />
        ) : review ? (
          <>
            <CallbackReview incident={inc} openHistory={() => setQuery({ view: "transaction" })} />
            {detail.timeline && <IncidentTimeline timeline={detail.timeline} />}
            {!closed && !access?.canAct && <p className="m-0 mt-3 text-xs text-amber-800">Read only. Sign in again with your passkey to update or resolve this incident.</p>}
          </>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-md border border-solid border-neutral-200 px-3 py-2">
                <p className="m-0 text-[11px] text-neutral-500">Events</p>
                <p className="m-0 text-[20px] font-bold tabular-nums">{inc.eventCount}</p>
              </div>
              <div className="rounded-md border border-solid border-neutral-200 px-3 py-2">
                <p className="m-0 text-[11px] text-neutral-500">First seen</p>
                <p className="m-0 text-[13px] font-semibold">{eat(inc.firstSeenAt)}</p>
              </div>
              <div className="rounded-md border border-solid border-neutral-200 px-3 py-2">
                <p className="m-0 text-[11px] text-neutral-500">Last seen</p>
                <p className="m-0 text-[13px] font-semibold">{eat(inc.lastSeenAt)}</p>
              </div>
            </div>

            {detail.rule && <p className="m-0 text-[12.5px] text-neutral-600">{detail.rule.watches}.</p>}

            {inc.autoResponse && (
              <p className="m-0 rounded-md border border-solid border-[#02665e]/25 bg-[#02665e]/[0.06] px-3 py-2 text-[12.5px] font-semibold text-[#02665e]">{autoResponseText(inc.autoResponse)}</p>
            )}

            {inc.summary && (
              <dl className="m-0 grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 rounded-md border border-solid border-neutral-200 p-3 text-[12.5px]">
                {Object.entries(inc.summary).filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length)).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-neutral-500">{humanize(k)}</dt>
                    <dd className="m-0 min-w-0 text-neutral-900"><SummaryValue v={v} /></dd>
                  </div>
                ))}
              </dl>
            )}

            {!closed && (userId || ip || prefix) && (
              <div>
                <p className="m-0 mb-2 text-[12px] font-semibold text-neutral-700">Respond</p>
                <div className="flex flex-wrap gap-2">
                  {ip && <button type="button" className={btn} onClick={() => setDialog({ kind: "block", target: ip })}><Ban className="h-4 w-4" />Block {ip}</button>}
                  {userId && <button type="button" className={btn} onClick={() => setDialog({ kind: "signout", userId })}><LogOut className="h-4 w-4" />Sign out everywhere</button>}
                  {userId && <button type="button" className={btn} onClick={() => setDialog({ kind: "unlock", userId })}><Unlock className="h-4 w-4" />Unlock sign-in</button>}
                  {userId && <button type="button" className={btn} onClick={() => setDialog({ kind: "forceReset", userId })}><KeyRound className="h-4 w-4" />Force password reset</button>}
                  {userId && ["R3", "R4"].includes(inc.ruleKey) && <button type="button" className={btn} onClick={() => setDialog({ kind: "hold", userId })}><Landmark className="h-4 w-4" />Hold payouts</button>}
                  {userId && (
                    <button type="button" className={btn} onClick={() => { try { sessionStorage.setItem("security:lookup", String(userId)); } catch { /* storage blocked */ } router.push("/admin/security/sessions"); }}>
                      Open sessions
                    </button>
                  )}
                  {prefix && <button type="button" className={btn} onClick={() => setDialog({ kind: "sms", target: prefix })}><MessageSquareOff className="h-4 w-4" />Pause SMS codes to +{prefix}</button>}
                </div>
              </div>
            )}

            {detail.timeline && (userId || ip) && <IncidentTimeline timeline={detail.timeline} />}

            {(inc.ruleKey !== "R9" || detail.audits.length > 0) && <div>
              <p className="m-0 mb-2 text-[12px] font-semibold text-neutral-700">Evidence from the audit log</p>
              {!detail.audits.length ? (
                <p className="m-0 text-[12.5px] text-neutral-500">This rule works from live signals, so there are no audit rows; the figures above are the evidence.</p>
              ) : (
                <div className="overflow-x-auto rounded-md border border-solid border-neutral-200">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead className="bg-neutral-50 text-[11px] text-neutral-600">
                      <tr><th className="px-2.5 py-1.5">When</th><th className="px-2.5 py-1.5">Action</th><th className="px-2.5 py-1.5">By</th><th className="px-2.5 py-1.5">IP</th></tr>
                    </thead>
                    <tbody>
                      {detail.audits.map((a) => (
                        <tr key={a.id} className="border-0 border-t border-solid border-neutral-100" title={a.ua ?? undefined}>
                          <td className="whitespace-nowrap px-2.5 py-1.5">{eat(a.createdAt)}</td>
                          <td className="px-2.5 py-1.5 font-mono text-[11.5px]">{a.action}</td>
                          <td className="px-2.5 py-1.5">{a.actorId ? `${(a.actorRole ?? "user").toLowerCase()} ${a.actorId}` : a.actorRole === "EXTERNAL" ? (a.entity.startsWith("github:") ? "GitHub" : a.entity.startsWith("aws:") ? "AWS" : "outside") : "system"}</td>
                          <td className="px-2.5 py-1.5 font-mono text-[11.5px]">{a.ip ?? ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>}

            {(inc.acknowledgedBy || inc.resolvedBy || inc.note) && (
              <div className="rounded-md border border-solid border-neutral-200 bg-neutral-50 p-3 text-[12.5px] text-neutral-700">
                {inc.acknowledgedBy && <p className="m-0">Acknowledged by {inc.acknowledgedBy}, {eat(inc.acknowledgedAt)}</p>}
                {inc.resolvedBy && <p className="m-0">{STATUS_LABEL[inc.status]} by {inc.resolvedBy}, {eat(inc.resolvedAt)}</p>}
                {inc.note && <p className="m-0 mt-1 text-neutral-900">{inc.note}</p>}
              </div>
            )}
            {!access?.canAct && !closed && <p className="m-0 text-[12px] text-neutral-500">You can read this incident. Responding needs a passkey sign-in from the last 5 minutes.</p>}
          </div>
        )}
      </CenterModal>

      {inc && (
        <>
          <ActionDialog
            open={dialog?.kind === "investigate"}
            onClose={() => setDialog(null)}
            title={dialog?.kind === "investigate" && dialog.action === "ESCALATE" ? "Escalate for internal review" : "Record an investigation note"}
            description={dialog?.kind === "investigate" && dialog.action === "ESCALATE" ? "This incident will appear in the Escalated queue until closed. Describe what needs review. No payment will be changed." : "Record the evidence checked and what remains to investigate. Saving a note acknowledges an open incident. Omit secrets and full account numbers."}
            confirmLabel={dialog?.kind === "investigate" && dialog.action === "ESCALATE" ? "Escalate" : "Save note"}
            run={(note) => post("/incidents/" + inc.ref + "/investigation", { action: dialog?.kind === "investigate" ? dialog.action : undefined, note })}
            onDone={() => void loadDetail(inc.ref)}
          />
          <ActionDialog
            open={dialog?.kind === "ack"}
            onClose={() => setDialog(null)}
            title="Acknowledge this incident"
            description="It stays open and keeps counting new events, but the queue shows someone is on it."
            confirmLabel="Acknowledge"
            run={(reason) => post(`/incidents/${inc.ref}/acknowledge`, { note: reason })}
            onDone={() => void loadDetail(inc.ref)}
          />
          <ActionDialog
            open={dialog?.kind === "resolve"}
            onClose={() => setDialog(null)}
            title={dialog?.kind === "resolve" && dialog.resolution === "FALSE_POSITIVE" ? "Mark as a false positive" : "Resolve this incident"}
            description={dialog?.kind === "resolve" && dialog.resolution === "FALSE_POSITIVE" ? "Counted against this rule on the Rules screen, so its thresholds can be tuned before it enforces." : review ? "Record the verified outcome, financial impact and any follow-up. Closing this incident does not change the transaction." : "A new event for the same subject opens a new incident."}
            confirmLabel={dialog?.kind === "resolve" && dialog.resolution === "FALSE_POSITIVE" ? "Mark false positive" : "Resolve"}
            run={(reason) => post(`/incidents/${inc.ref}/resolve`, { resolution: dialog?.kind === "resolve" ? dialog.resolution : "RESOLVED", note: reason })}
            onDone={() => void loadDetail(inc.ref)}
          />
          <ActionDialog
            open={dialog?.kind === "block"}
            onClose={() => setDialog(null)}
            danger
            title={`Block ${dialog?.kind === "block" ? dialog.target : ""}`}
            description="Every request from this address is refused until the block ends. At most 7 days; permanent rules belong on the IP allowlist page."
            confirmLabel="Block"
            run={(reason) => post("/network/block", { target: dialog?.kind === "block" ? dialog.target : "", minutes, reason, incidentRef: inc.ref })}
          >
            <label className="mb-3 block text-[12px] font-semibold text-neutral-700">
              For how long
              <select className={`${field} mt-1`} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                <option value={60}>1 hour</option>
                <option value={360}>6 hours</option>
                <option value={1440}>24 hours</option>
                <option value={10080}>7 days</option>
              </select>
            </label>
          </ActionDialog>
          <ActionDialog
            open={dialog?.kind === "signout"}
            onClose={() => setDialog(null)}
            danger
            title="Sign this account out everywhere"
            description="Every session and live connection of this account ends now. The person can sign in again with their credentials."
            confirmLabel="Sign out everywhere"
            run={(reason) => post("/sessions/revoke-all", { userId: dialog?.kind === "signout" ? dialog.userId : 0, reason, incidentRef: inc.ref })}
          />
          <ActionDialog
            open={dialog?.kind === "unlock"}
            onClose={() => setDialog(null)}
            title="Unlock sign-in for this account"
            description="Clears the failed sign-in lock on the account's email and phone. Only do this once you are sure the attempts were the owner's."
            confirmLabel="Unlock"
            run={(reason) => post("/accounts/unlock", { userId: dialog?.kind === "unlock" ? dialog.userId : 0, reason, incidentRef: inc.ref })}
          />
          <ActionDialog
            open={dialog?.kind === "forceReset"}
            onClose={() => setDialog(null)}
            danger
            title="Force a password reset"
            description="Signs the account out everywhere. Password sign-in is refused until the person sets a new password through Forgot password. Admin accounts go through recovery instead."
            confirmLabel="Force reset"
            run={(reason) => post("/accounts/force-reset", { userId: dialog?.kind === "forceReset" ? dialog.userId : 0, reason, incidentRef: inc.ref })}
          />
          <ActionDialog
            open={dialog?.kind === "hold"}
            onClose={() => setDialog(null)}
            danger
            title="Hold this account's payouts"
            description="Owner payouts and sales withdrawals pause at once and nothing goes out automatically. Releasing needs the finance code."
            confirmLabel="Hold payouts"
            run={(reason) => post("/payouts/hold", { userId: dialog?.kind === "hold" ? dialog.userId : 0, reason, incidentRef: inc.ref })}
          />
          <ActionDialog
            open={dialog?.kind === "sms"}
            onClose={() => setDialog(null)}
            danger
            title={`Pause SMS codes to +${dialog?.kind === "sms" ? dialog.target : ""}`}
            description="Sign-in codes by text message stop for numbers starting with this prefix. Email codes keep working."
            confirmLabel="Pause SMS codes"
            run={(reason) => post("/network/sms-pause", { target: dialog?.kind === "sms" ? dialog.target : "", minutes, reason, incidentRef: inc.ref })}
          >
            <label className="mb-3 block text-[12px] font-semibold text-neutral-700">
              For how long
              <select className={`${field} mt-1`} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                <option value={60}>1 hour</option>
                <option value={360}>6 hours</option>
                <option value={1440}>24 hours</option>
              </select>
            </label>
          </ActionDialog>
        </>
      )}
    </div>
  );
}
