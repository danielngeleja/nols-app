"use client";

/**
 * Long-stay home inspections for a Sales Partner (docs/LONG_STAY_RENTALS.md
 * section 13). The partner goes to the home and reports from there: the
 * phone's position, three photos taken on site, the standards checklist and
 * a recommendation. The server measures the distance from the listing's pin
 * and flags anything odd; NoLSAF then passes, fails or asks for a redo.
 * The flat fee is earned for every report NoLSAF accepts, pass or fail.
 *
 * Layout: a journey strip (invitations to passed or failed), each home to
 * visit as a card with its deadline and a four-step report tracker, and the
 * report itself as connected steps. Answers, position and notes are kept on
 * the phone as a draft; photos are not, so they are retaken after closing.
 */
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, ArrowRight, Camera, Check, CheckCircle2, ChevronRight, ClipboardCheck, Clock3, Crosshair, Footprints, Home, ListChecks, Loader2, Lock, Navigation, Phone, RotateCcw, Scale, User, X, XCircle } from "lucide-react";
import apiClient from "@/lib/apiClient";
import SalesShell from "@/components/SalesShell";
import SalesPageHeader from "@/components/sales/SalesPageHeader";
import { inspectionDate } from "@/lib/salesInspection";

type CheckItem = { key: string; label: string; required: boolean };
type Finding = { note: string; photoIndex?: number };
type Answer = "PASS" | "FAIL" | "NA";
type Position = { lat: number; lng: number; accuracy: number; at: string };
type Inspection = {
  monthlyChecks?: CheckItem[];
  ref: string;
  status: "INVITED" | "ASSIGNED" | "SUBMITTED" | "PASSED" | "FAILED";
  reason: string;
  assignedAt: string | null;
  dueBy: string | null;
  /** Set while INVITED: accept or decline before this time. */
  replyBy?: string | null;
  home: { title: string | null; type: string | null; area: string; pin: { lat: number; lng: number } | null; listing: { monthlyRent: number; currency: string; furnished: string; utilities: Record<string, string>; letMonthly?: { room: string | null; count: number } | null } | null };
  landlord: { name: string | null; phone: string | null };
  reviewNote: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  feeAmount: number | null;
};
type Visit = { ref: string; visitAt: string; note: string | null; home: { title: string | null; area: string; pin: { lat: number; lng: number } | null }; tenant: { name: string | null; phone: string | null } };
type Data = { checklist: CheckItem[]; photoSlots: Array<{ label: string; hint: string }>; items: Inspection[]; inspectionFee?: number };

const DECLINE_REASONS = ["Too far from my area", "No time in the next 5 days", "I know the landlord personally", "I am travelling"];

/** Short labels for the phone; the full standard shows under each one. */
const SHORT: Record<string, string> = {
  MATCHES_LISTING: "Matches the listing",
  LOCATION: "At the listed location",
  RIGHT_TO_LET: "Owner seen, proof to let",
  WATER: "Running water",
  POWER: "Electricity and meter",
  SANITATION: "Toilet and bathroom",
  SECURITY: "Doors and windows lock",
  STRUCTURE: "No leaks or damp",
  SAFETY: "No wiring or fire risk",
  ACCESS: "Road access in rain",
  FURNISHING: "Supplied items as listed",
  UTILITIES_AS_LISTED: "Utilities as listed",
};

const mapsLink = (pin: { lat: number; lng: number }) => `https://www.google.com/maps/dir/?api=1&destination=${pin.lat},${pin.lng}`;
const tzs = (n: number) => `TZS ${Math.round(n).toLocaleString("en-US")}`;
/** A nightly listing that also rents monthly: the part a tenant gets, which is what to inspect. */
const monthlyPart = (item: Inspection) => {
  const let_ = item.home.listing?.letMonthly;
  if (!let_) return null;
  return let_.room ? `inspect the ${let_.room} room${let_.count > 1 ? ` (${let_.count} let monthly)` : ""}` : "inspect the whole place";
};
const rentLine = (item: Inspection) => [
  item.home.area,
  item.home.listing ? `${item.home.listing.currency} ${item.home.listing.monthlyRent.toLocaleString("en-US")} a month` : null,
  monthlyPart(item),
  item.reason === "AFTER_DISPUTE" ? "after a tenant complaint" : item.reason === "YEARLY" ? "yearly check" : null,
].filter(Boolean).join(" · ");
const isRedo = (item: Inspection) => item.status === "ASSIGNED" && !!item.reviewedAt;

/* ---------- draft kept on the phone ---------- */
type Draft = { position: Position | null; checks: Record<string, Answer>; findings: Record<string, Finding>; recommendation: "PASS" | "FAIL" | ""; note: string };
const DRAFT_POSITION_MAX_AGE = 2 * 3_600_000;
const draftKey = (ref: string) => `nolsaf:inspection-draft:${ref}`;
function readDraft(ref: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(draftKey(ref));
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    if (d.position && Date.now() - new Date(d.position.at).getTime() > DRAFT_POSITION_MAX_AGE) d.position = null;
    return d;
  } catch { return null; }
}
function writeDraft(ref: string, draft: Draft) { try { window.localStorage.setItem(draftKey(ref), JSON.stringify(draft)); } catch { /* storage off */ } }
function clearDraft(ref: string) { try { window.localStorage.removeItem(draftKey(ref)); } catch { /* storage off */ } }

export default function SalesInspectionsPage() {
  return (
    <SalesShell>
      <Suspense fallback={<LoadingInspections />}>
        <InspectionQueue />
      </Suspense>
    </SalesShell>
  );
}

function LoadingInspections() {
  return <div role="status" aria-label="Loading inspections" className="grid min-h-32 place-items-center text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /></div>;
}

function InspectionQueue() {
  const focusedRef = useSearchParams().get("inspection");
  const [data, setData] = useState<Data | null>(null);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError("");
    try {
      const [a, b] = await Promise.all([
        apiClient.get<Data>("/api/sales/long-stay/inspections", { params: { inspection: focusedRef }, signal }),
        apiClient.get<{ items: Visit[] }>("/api/sales/long-stay/visits", { signal }).catch(() => ({ data: { items: [] } })),
      ]);
      if (signal?.aborted) return;
      setData(a.data);
      setVisits(b.data.items);
    } catch (requestError: any) {
      if (signal?.aborted) return;
      setError(requestError?.response?.data?.error || "Could not load your inspections.");
    }
  }, [focusedRef]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const focused = data?.items.find((item) => item.ref === focusedRef);
  const otherItems = data?.items.filter((item) => item.ref !== focusedRef) ?? [];
  const invites = otherItems.filter((i) => i.status === "INVITED");
  const todo = otherItems.filter((i) => i.status === "ASSIGNED");
  const rest = otherItems.filter((i) => i.status !== "ASSIGNED" && i.status !== "INVITED");

  const card = (item: Inspection, emphasized = false) => item.status === "INVITED" ? (
    <InvitationCard item={item} fee={data?.inspectionFee ?? null} emphasized={emphasized} onChanged={(accepted) => { if (accepted) setOpen(null); void load(); }} />
  ) : item.status === "ASSIGNED" && data ? (
    <VisitCard item={item} data={data} open={open === item.ref} emphasized={emphasized} onOpen={() => setOpen(item.ref)} onClose={() => setOpen(null)} onDone={() => { setOpen(null); void load(); }} />
  ) : (
    <div className={`overflow-hidden rounded-xl border border-solid bg-white ${emphasized ? "border-emerald-300 ring-1 ring-emerald-100" : "border-slate-200"}`}><ReportRow item={item} /></div>
  );

  return (
      <div id="sales-inspections" className="w-full space-y-5">
        <style>{`#sales-inspections, #sales-inspections * { box-sizing: border-box; }`}</style>
        <SalesPageHeader
          title="Home inspections"
          description="Arrange each visit with the landlord. Submit your location, photos and findings from the home."
          icon={ClipboardCheck}
          actions={<Link href="/sales/leads" className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-solid border-slate-200 px-3 text-xs font-semibold text-[#02665e] no-underline hover:bg-emerald-50"><ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back to Leads</Link>}
        />
        {error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <p className="m-0">{error}</p>
            <button type="button" onClick={() => void load()} className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-rose-800 underline">Retry</button>
          </div>
        ) : null}

        {!data ? (!error ? <LoadingInspections /> : null) : (
          <>
            <JourneyStrip items={data.items} />

            {focusedRef ? focused ? (
              <section aria-label="Selected inspection">{card(focused, true)}</section>
            ) : (
              <p role="status" className="m-0 rounded-lg border border-solid border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">This inspection is no longer available in your workspace. Your current assignments are below.</p>
            ) : null}

            {invites.length ? (
              <section aria-label="Invitations">
                <SectionTitle label="Invitations" count={invites.length} tone="bg-violet-100 text-violet-800" />
                <ul className="m-0 mt-2 list-none space-y-2 p-0">
                  {invites.map((item) => <li key={item.ref}>{card(item)}</li>)}
                </ul>
              </section>
            ) : null}

            <section aria-label="To visit">
              <SectionTitle label={focused?.status === "ASSIGNED" ? "Other visits" : "To visit"} count={todo.length} tone="bg-amber-100 text-amber-800" />
              {todo.length === 0 ? (
                <div className="mt-2 flex items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-4">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400"><Home className="h-4 w-4" aria-hidden /></span>
                  <p className="m-0 text-[13px] text-slate-500">{focused?.status === "ASSIGNED" ? "No other visits scheduled." : invites.length ? "Accept an invitation above to add it here." : "No homes to inspect right now. NoLSAF texts you when it has an invitation."}</p>
                </div>
              ) : (
                <ul className="m-0 mt-2 list-none space-y-3 p-0">
                  {todo.map((item) => <li key={item.ref}>{card(item)}</li>)}
                </ul>
              )}
            </section>

            {visits.length ? (
              <section aria-label="Tenant visits">
                <SectionTitle label="Tenant visits to accompany" count={visits.length} tone="bg-slate-100 text-slate-700" />
                <ul className="m-0 mt-2 list-none overflow-hidden rounded-xl border border-solid border-slate-200 bg-white p-0">
                  {visits.map((v) => (
                    <li key={v.ref} className="flex flex-wrap items-start gap-3 border-0 border-t border-solid border-slate-100 px-4 py-3 first:border-t-0">
                      <Footprints className="mt-0.5 h-4 w-4 shrink-0 text-[#02665e]" />
                      <div className="min-w-0 flex-1 text-[13px]">
                        <p className="m-0 font-semibold text-slate-900">{v.home.title} <span className="font-normal text-slate-500">{v.home.area}</span></p>
                        <p className="m-0 mt-0.5 text-slate-700">{inspectionDate(v.visitAt)} · {v.tenant.name || "Tenant"}{v.tenant.phone ? <> · <a href={`tel:${v.tenant.phone}`} className="font-semibold text-[#02665e] no-underline">{v.tenant.phone}</a></> : null}</p>
                        {v.note ? <p className="m-0 mt-0.5 text-slate-500">{v.note}</p> : null}
                      </div>
                      {v.home.pin ? <a href={mapsLink(v.home.pin)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#02665e] no-underline"><Navigation className="h-3.5 w-3.5" />Directions</a> : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {rest.length ? (
              <section aria-label="Submitted reports">
                <SectionTitle label="Submitted reports" count={rest.length} tone="bg-slate-100 text-slate-700" />
                <ul className="m-0 mt-2 list-none overflow-hidden rounded-xl border border-solid border-slate-200 bg-white p-0">
                  {rest.map((item) => (
                    <li key={item.ref} className="border-0 border-t border-solid border-slate-100 first:border-t-0"><ReportRow item={item} /></li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </div>
  );
}

function SectionTitle({ label, count, tone }: { label: string; count: number; tone: string }) {
  return (
    <h2 className="m-0 flex items-center gap-2 text-sm font-bold text-slate-900">
      {label}<span className={`grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold tabular-nums ${count ? tone : "bg-slate-100 text-slate-400"}`}>{count}</span>
    </h2>
  );
}

/** Where every inspection stands, as one connected strip, with what the partner earned. */
function JourneyStrip({ items }: { items: Inspection[] }) {
  const count = (s: Inspection["status"]) => items.filter((i) => i.status === s).length;
  const earned = items.filter((i) => i.status === "PASSED" || i.status === "FAILED").reduce((sum, i) => sum + (i.feeAmount || 0), 0);
  const steps = [
    { label: "Invitations", n: count("INVITED"), on: "bg-violet-50 text-violet-800", num: "text-violet-900" },
    { label: "To visit", n: count("ASSIGNED"), on: "bg-amber-50 text-amber-800", num: "text-amber-900" },
    { label: "With NoLSAF", n: count("SUBMITTED"), on: "bg-sky-50 text-sky-800", num: "text-sky-900" },
    { label: "Passed", n: count("PASSED"), on: "bg-emerald-50 text-emerald-800", num: "text-emerald-900" },
    { label: "Failed", n: count("FAILED"), on: "bg-rose-50 text-rose-700", num: "text-rose-800" },
  ];
  return (
    <section aria-label="Your inspections" className="rounded-xl border border-solid border-slate-200 bg-white p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="m-0 text-[12px] font-semibold text-slate-500">Your inspections</p>
        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-bold tabular-nums ${earned ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-500"}`}>{tzs(earned)} earned</span>
      </div>
      <ol className="m-0 flex list-none items-stretch gap-1 p-0">
        {steps.map((s, i) => (
          <li key={s.label} className="flex min-w-0 flex-1 items-center gap-1">
            <span className={`flex min-w-0 flex-1 flex-col items-center rounded-lg px-1 py-2.5 ${s.n ? s.on : "bg-slate-50 text-slate-400"}`}>
              <span className={`text-lg font-bold leading-6 tabular-nums sm:text-xl ${s.n ? s.num : "text-slate-300"}`}>{s.n}</span>
              <span className="w-full truncate text-center text-[10.5px] font-medium sm:text-[11.5px]">{s.label}</span>
            </span>
            {i < steps.length - 1 ? <ChevronRight className="hidden h-4 w-4 shrink-0 text-slate-300 sm:block" aria-hidden /> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

function timeLeft(iso: string | null | undefined) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "expired";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h >= 1 ? `${h}h ${m}m left` : `${m}m left`;
}

/** Days (or hours) left to report, for the visit card's countdown. */
function dueLeft(iso: string | null): { value: string; caption: string; tone: string } | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return { value: "Overdue", caption: `since ${inspectionDate(iso)}`, tone: "text-rose-700" };
  const days = Math.floor(ms / 86_400_000);
  if (days >= 1) return { value: `${days} day${days === 1 ? "" : "s"}`, caption: "to report", tone: days <= 1 ? "text-rose-700" : "text-amber-800" };
  return { value: `${Math.max(1, Math.floor(ms / 3_600_000))}h`, caption: "to report", tone: "text-rose-700" };
}

/**
 * An invitation from NoLSAF: what the home is, what the partner earns, and
 * how long they have to answer. Contact and exact pin open only after accepting.
 */
function InvitationCard({ item, fee, emphasized, onChanged }: { item: Inspection; fee: number | null; emphasized?: boolean; onChanged: (accepted: boolean) => void }) {
  const [mode, setMode] = useState<"idle" | "decline">("idle");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState("");
  const left = timeLeft(item.replyBy);
  const urgent = item.replyBy ? new Date(item.replyBy).getTime() - Date.now() < 6 * 3_600_000 : false;

  const act = async (kind: "accept" | "decline") => {
    if (kind === "decline" && reason.trim().length < 3) { setError("Tell NoLSAF briefly why you cannot go."); return; }
    setBusy(kind);
    setError("");
    try {
      await apiClient.post(`/api/sales/long-stay/inspections/${encodeURIComponent(item.ref)}/${kind}`, kind === "decline" ? { reason: reason.trim() } : {});
      onChanged(kind === "accept");
    } catch (requestError: any) {
      setError(requestError?.response?.data?.error || "Could not send your answer. Try again.");
      setBusy(null);
    }
  };

  return (
    <article className={`overflow-hidden rounded-lg border border-solid bg-white ${emphasized ? "border-violet-300 ring-1 ring-violet-100" : "border-violet-200"}`}>
      <div className="flex flex-wrap items-start gap-3 px-4 py-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-violet-50 text-violet-700"><ClipboardCheck className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[11.5px] font-semibold text-violet-700">NoLSAF invites you to inspect</p>
          <p className="m-0 mt-0.5 truncate text-sm font-semibold text-slate-900">A long-stay home in {item.home.area || "your area"}</p>
          <p className="m-0 mt-0.5 text-[12.5px] text-slate-500">
            {item.home.type ? `${item.home.type.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())} · ` : ""}
            {item.home.listing ? `${item.home.listing.currency} ${item.home.listing.monthlyRent.toLocaleString("en-US")} a month` : "Monthly rental"}
            {monthlyPart(item) ? ` · ${monthlyPart(item)}` : ""}
            {item.reason === "AFTER_DISPUTE" ? " · after a tenant complaint" : item.reason === "YEARLY" ? " · yearly check" : " · first inspection"}
          </p>
        </div>
        {left ? (
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-semibold tabular-nums ${urgent ? "bg-rose-50 text-rose-700" : "bg-violet-50 text-violet-800"}`}>
            <Clock3 className="h-3.5 w-3.5" />Reply: {left}
          </span>
        ) : null}
      </div>

      <dl className="m-0 grid grid-cols-1 gap-px border-0 border-t border-solid border-slate-100 bg-slate-100 sm:grid-cols-3">
        <div className="bg-white px-4 py-2.5">
          <dt className="text-[11px] font-semibold text-slate-500">You earn</dt>
          <dd className="m-0 text-[14px] font-bold text-emerald-700">{fee ? `TZS ${fee.toLocaleString("en-US")}` : "Flat fee"}</dd>
          <p className="m-0 text-[11px] text-slate-400">For a report NoLSAF accepts, pass or fail</p>
        </div>
        <div className="bg-white px-4 py-2.5">
          <dt className="text-[11px] font-semibold text-slate-500">Time to visit</dt>
          <dd className="m-0 text-[14px] font-bold text-slate-900">5 days</dd>
          <p className="m-0 text-[11px] text-slate-400">Starts when you accept</p>
        </div>
        <div className="bg-white px-4 py-2.5">
          <dt className="text-[11px] font-semibold text-slate-500">After you accept</dt>
          <dd className="m-0 text-[13px] font-semibold text-slate-900">Landlord contact and exact pin</dd>
          <p className="m-0 text-[11px] text-slate-400">Then 3 photos, location and checklist from the home</p>
        </div>
      </dl>

      {mode === "decline" ? (
        <div className="border-0 border-t border-solid border-slate-100 px-4 py-3">
          <p className="m-0 text-[12.5px] font-semibold text-slate-700">Why can you not go? NoLSAF will invite someone else.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {DECLINE_REASONS.map((r) => (
              <button key={r} type="button" onClick={() => { setReason(r); setError(""); }}
                className={`cursor-pointer rounded-md border border-solid px-2.5 py-1 text-[12px] [font-family:inherit] ${reason === r ? "border-[#02665e] bg-[#02665e]/5 text-[#02665e]" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}>{r}</button>
            ))}
          </div>
          <input value={reason} onChange={(e) => { setReason(e.target.value); setError(""); }} maxLength={300} placeholder="Or write your own reason"
            className="mt-2 block h-9 w-full rounded-md border border-solid border-slate-300 px-2.5 text-sm outline-none focus:border-[#02665e] [font-family:inherit]" />
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy !== null} onClick={() => void act("decline")} className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-slate-800 px-3.5 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-60 [font-family:inherit]">
              {busy === "decline" ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}Decline invitation
            </button>
            <button type="button" onClick={() => { setMode("idle"); setReason(""); setError(""); }} className="inline-flex min-h-9 cursor-pointer items-center rounded-md border border-solid border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 [font-family:inherit]">Back</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 border-0 border-t border-solid border-slate-100 px-4 py-3">
          <button type="button" disabled={busy !== null} onClick={() => void act("accept")} className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-sm font-semibold text-white hover:bg-[#014e47] disabled:opacity-60 [font-family:inherit]">
            {busy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Accept, I will visit
          </button>
          <button type="button" disabled={busy !== null} onClick={() => setMode("decline")} className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 [font-family:inherit]">
            <X className="h-4 w-4" />I can&apos;t go
          </button>
          <span className="text-[12px] text-slate-500">If you do not reply in time, NoLSAF asks another partner.</span>
        </div>
      )}
      {error ? <p className="m-0 px-4 pb-3 text-[12.5px] text-rose-700">{error}</p> : null}
    </article>
  );
}

/* ---------- a home to visit ---------- */

type StepState = "done" | "current" | "todo";
type Progress = { position: boolean; photos: number; answered: number; total: number; standardsDone: boolean; verdict: boolean };

function stepStates(p: Progress, photoTotal: number): StepState[] {
  const done = [p.position, p.photos === photoTotal, p.standardsDone, p.verdict];
  const first = done.findIndex((d) => !d);
  return done.map((d, i) => (d ? "done" : i === first ? "current" : "todo"));
}

function VisitCard({ item, data, open, emphasized, onOpen, onClose, onDone }: { item: Inspection; data: Data; open: boolean; emphasized?: boolean; onOpen: () => void; onClose: () => void; onDone: () => void }) {
  const due = dueLeft(item.dueBy);
  const redo = isRedo(item);
  // The draft is read when the card is shown and again after the form closes.
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => { if (!open) setDraft(readDraft(item.ref)); }, [open, item.ref]);
  const checklist = useMemo(() => [...data.checklist, ...(item.monthlyChecks ?? [])], [data.checklist, item.monthlyChecks]);
  const summary: Progress = useMemo(() => {
    const checks = draft?.checks ?? {};
    const answered = checklist.filter((c) => checks[c.key]).length;
    return { position: !!draft?.position, photos: 0, answered, total: checklist.length, standardsDone: answered === checklist.length, verdict: false };
  }, [draft, checklist]);
  const started = !!draft && (summary.position || summary.answered > 0 || !!draft.note);

  return (
    <article className={`overflow-hidden rounded-xl border border-solid bg-white ${redo ? "border-amber-300" : emphasized ? "border-emerald-300 ring-1 ring-emerald-100" : "border-amber-200"}`}>
      {redo ? (
        <div className="flex items-start gap-2.5 border-0 border-b border-solid border-amber-200 bg-amber-50 px-4 py-2.5">
          <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden />
          <div className="min-w-0 flex-1 text-[12.5px]">
            <p className="m-0 font-semibold text-amber-900">Sent back to redo</p>
            {item.reviewNote ? <p className="m-0 mt-0.5 text-amber-900/90">NoLSAF: {item.reviewNote}</p> : null}
            <p className="m-0 mt-0.5 text-amber-800">Visit again and send a new report. No fee until NoLSAF accepts it.</p>
          </div>
        </div>
      ) : null}

      <div className="flex items-start gap-3 px-4 py-3.5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-700"><Home className="h-5 w-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="m-0 truncate text-[14px] font-bold text-slate-900">{item.home.title || "Long-stay home"}</p>
          <p className="m-0 mt-0.5 text-[12.5px] text-slate-500">{rentLine(item)}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {item.landlord.name ? <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[12px] font-medium text-slate-700"><User className="h-3.5 w-3.5" aria-hidden />{item.landlord.name}</span> : null}
            {item.landlord.phone ? <a href={`tel:${item.landlord.phone}`} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[12px] font-semibold text-[#02665e] no-underline hover:bg-emerald-100"><Phone className="h-3.5 w-3.5" aria-hidden />Call landlord</a> : null}
            {item.home.pin ? <a href={mapsLink(item.home.pin)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[12px] font-semibold text-[#02665e] no-underline hover:bg-emerald-100"><Navigation className="h-3.5 w-3.5" aria-hidden />Directions</a> : null}
          </div>
        </div>
        {due ? (
          <div className="shrink-0 text-right">
            <p className={`m-0 text-lg font-bold leading-6 tabular-nums ${due.tone}`}>{due.value}</p>
            <p className="m-0 text-[11px] text-slate-500">{due.caption}</p>
          </div>
        ) : null}
      </div>

      {open ? (
        <ReportForm key={item.ref} item={item} data={data} onDone={onDone} onCancel={onClose} />
      ) : (
        <div className="border-0 border-t border-solid border-slate-100 bg-slate-50/60 px-4 py-3">
          <p className="m-0 mb-2 text-[11.5px] font-medium text-slate-500">Your report, from the home</p>
          <StepTracker progress={summary} photoTotal={data.photoSlots.length} />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={onOpen} className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3.5 text-sm font-semibold text-white hover:bg-[#014e47] [font-family:inherit]">
              <ClipboardCheck className="h-4 w-4" aria-hidden />{started ? "Continue report" : "Start on-site report"}<ArrowRight className="h-4 w-4" aria-hidden />
            </button>
            <span className="text-[12px] text-slate-500">Open it when you arrive. Same fee for a pass or a fail.</span>
          </div>
        </div>
      )}
    </article>
  );
}

/** The four report steps as connected tiles that fill as the partner goes. */
function StepTracker({ progress, photoTotal }: { progress: Progress; photoTotal: number }) {
  const states = stepStates(progress, photoTotal);
  const tiles = [
    { icon: Crosshair, label: "Position", sub: progress.position ? "Captured" : "At the home" },
    { icon: Camera, label: "Photos", sub: `${progress.photos} of ${photoTotal}`, meter: { done: progress.photos, total: photoTotal } },
    { icon: ListChecks, label: "Standards", sub: `${progress.answered} of ${progress.total}`, meter: { done: progress.answered, total: progress.total } },
    { icon: Scale, label: "Verdict", sub: "Pass or fail" },
  ];
  return (
    <ol className="m-0 grid list-none grid-cols-2 gap-1.5 p-0 sm:flex sm:items-stretch sm:gap-1">
      {tiles.map((t, i) => {
        const s = states[i];
        return (
          <li key={t.label} className="flex min-w-0 flex-1 items-center gap-1">
            <span className={`flex min-w-0 flex-1 flex-col rounded-lg border border-solid px-2.5 py-2 ${s === "done" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : s === "current" ? "border-emerald-500 bg-white text-slate-900" : "border-slate-200 bg-white text-slate-500"}`}>
              <span className="flex items-center justify-between"><t.icon className="h-4 w-4" aria-hidden />{s === "done" ? <Check className="h-4 w-4" aria-hidden /> : null}</span>
              <span className="mt-1 text-[12.5px] font-semibold">{t.label}</span>
              {t.meter && s !== "done" ? (
                <span className="mt-1 flex gap-0.5" aria-hidden>{Array.from({ length: Math.min(t.meter.total, 12) }, (_, n) => <span key={n} className={`h-1 flex-1 rounded-full ${n < t.meter!.done ? "bg-emerald-500" : "bg-slate-200"}`} />)}</span>
              ) : <span className={`text-[11px] ${s === "done" ? "text-emerald-700" : "text-slate-500"}`}>{t.sub}</span>}
            </span>
            {i < tiles.length - 1 ? <ChevronRight className="hidden h-4 w-4 shrink-0 text-slate-300 sm:block" aria-hidden /> : null}
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- the on-site report ---------- */

function Toggle({ value, options, onPick, labelledBy }: { value: Answer | undefined; options: Answer[]; onPick: (v: Answer) => void; labelledBy: string }) {
  const meta: Record<Answer, { label: string; icon: typeof Check | null; on: string }> = {
    PASS: { label: "Yes", icon: Check, on: "bg-emerald-600 text-white shadow-sm" },
    FAIL: { label: "No", icon: X, on: "bg-rose-600 text-white shadow-sm" },
    NA: { label: "N/A", icon: null, on: "bg-white text-slate-800 shadow-sm ring-1 ring-inset ring-slate-300" },
  };
  return (
    <span role="group" aria-labelledby={labelledBy} className="inline-grid shrink-0 grid-flow-col auto-cols-[4rem] gap-[3px] rounded-full bg-slate-100 p-[3px]">
      {options.map((o) => {
        const m = meta[o];
        const on = value === o;
        return (
          <button key={o} type="button" aria-pressed={on} onClick={() => onPick(o)}
            className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1 rounded-full border-0 text-[12.5px] font-semibold transition [font-family:inherit] ${on ? m.on : "bg-transparent text-slate-500 hover:text-slate-800"}`}>
            {m.icon ? <m.icon className="h-3.5 w-3.5" aria-hidden /> : null}{m.label}
          </button>
        );
      })}
    </span>
  );
}

function StepHead({ n, state, title, sub, right, onClick }: { n: number; state: StepState; title: string; sub?: string; right?: React.ReactNode; onClick?: () => void }) {
  const badge = state === "done" ? "bg-emerald-600 text-white" : state === "current" ? "bg-amber-400 text-amber-950" : "bg-slate-100 text-slate-500";
  const Inner = (
    <>
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-bold ${badge}`}>{state === "done" ? <Check className="h-4 w-4" aria-hidden /> : n}</span>
      <span className="min-w-0 flex-1 text-left">
        <span className={`block text-[13.5px] font-semibold ${state === "todo" ? "text-slate-500" : "text-slate-900"}`}>{title}</span>
        {sub ? <span className="block text-[11.5px] text-slate-500">{sub}</span> : null}
      </span>
      {right}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent p-0 [font-family:inherit]">{Inner}</button>
  ) : <div className="flex items-center gap-3">{Inner}</div>;
}

function ReportForm({ item, data, onDone, onCancel }: { item: Inspection; data: Data; onDone: () => void; onCancel: () => void }) {
  const initial = useMemo(() => readDraft(item.ref), [item.ref]);
  const [position, setPosition] = useState<Position | null>(initial?.position ?? null);
  const [locating, setLocating] = useState(false);
  const [photos, setPhotos] = useState<Array<File | null>>(() => data.photoSlots.map(() => null));
  const [checks, setChecks] = useState<Record<string, Answer>>(initial?.checks ?? {});
  const [findings, setFindings] = useState<Record<string, Finding>>(initial?.findings ?? {});
  const [recommendation, setRecommendation] = useState<"PASS" | "FAIL" | "">(initial?.recommendation ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [opened, setOpened] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ distanceMeters: number | null; flags: string[] } | null>(null);

  // Keep the draft on the phone as the partner goes (photos stay in memory only).
  useEffect(() => {
    if (result) return;
    writeDraft(item.ref, { position, checks, findings, recommendation, note });
  }, [item.ref, position, checks, findings, recommendation, note, result]);

  // Thumbnails for the photos taken.
  const thumbs = useMemo(() => photos.map((p) => (p ? URL.createObjectURL(p) : null)), [photos]);
  useEffect(() => () => thumbs.forEach((u) => { if (u) URL.revokeObjectURL(u); }), [thumbs]);

  const checklist = [...data.checklist, ...(item.monthlyChecks ?? [])];
  const required = checklist.filter((c) => c.required);
  const optional = checklist.filter((c) => !c.required);
  const requiredFailed = required.filter((c) => checks[c.key] && checks[c.key] !== "PASS");
  const answered = checklist.filter((c) => checks[c.key]).length;
  const failedChecks = checklist.filter(({ key }) => checks[key] === "FAIL");
  const findingsOk = failedChecks.every(({ key }) => (findings[key]?.note.trim().length ?? 0) >= 3);
  const photoCount = photos.filter(Boolean).length;
  const standardsDone = answered === checklist.length && findingsOk;
  const verdictDone = !!recommendation && note.trim().length >= 10 && !(recommendation === "PASS" && requiredFailed.length);
  const progress: Progress = { position: !!position, photos: photoCount, answered, total: checklist.length, standardsDone, verdict: verdictDone };
  const states = stepStates(progress, data.photoSlots.length);
  const doneCount = states.filter((s) => s === "done").length;
  const current = states.indexOf("current");
  const isOpen = (i: number) => opened === i || (opened === null && i === current);
  const toggleOpen = (i: number) => setOpened((now) => (now === i || (now === null && i === current) ? -1 : i));

  const locate = () => {
    setError("");
    if (!("geolocation" in navigator)) { setError("This phone cannot share its location."); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setPosition({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy), at: new Date(p.timestamp).toISOString() }); setLocating(false); setOpened(null); },
      () => { setError("Allow location for this site, stand outside the home and try again."); setLocating(false); },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };

  const changePhoto = (index: number, file: File | null) => {
    if (file && file.size > 8 * 1024 * 1024) { setError("Each photo must be 8 MB or smaller."); return; }
    setPhotos((now) => now.map((photo, n) => n === index ? file : photo));
    setError("");
  };

  const answer = (key: string, value: Answer) => {
    setChecks((c) => ({ ...c, [key]: value }));
    if (value === "FAIL" && required.some((c) => c.key === key)) setRecommendation((r) => r === "PASS" ? "" : r);
    setError("");
  };

  const updateFinding = (key: string, change: Partial<Finding>) => {
    setFindings((now) => ({ ...now, [key]: { ...(now[key] ?? { note: "" }), ...change } }));
    setError("");
  };

  const submit = async () => {
    setError("");
    if (!position) return setError("Capture your position at the home first.");
    if (photoCount !== data.photoSlots.length) return setError("Take exactly three photos at the home, one for each slot.");
    if (answered !== checklist.length) return setError("Answer every item on the checklist.");
    if (!findingsOk) return setError("Add a short finding for every item answered No.");
    if (!recommendation) return setError("Recommend pass or fail.");
    if (recommendation === "PASS" && requiredFailed.length) return setError("A home cannot pass while a required item is not met.");
    if (note.trim().length < 10) return setError("Write a short note of what you saw (10 characters or more).");
    const form = new FormData();
    photos.forEach((photo) => { if (photo) form.append("photos", photo); });
    form.append("latitude", String(position.lat));
    form.append("longitude", String(position.lng));
    form.append("accuracyMeters", String(position.accuracy));
    form.append("capturedAt", position.at);
    form.append("checklist", JSON.stringify(Object.fromEntries(checklist.map(({ key }) => [key, checks[key]]))));
    form.append("findings", JSON.stringify(Object.fromEntries(failedChecks.map(({ key }) => [key, findings[key]]))));
    form.append("recommendation", recommendation);
    form.append("note", note.trim());
    setBusy(true);
    try {
      const response = await apiClient.post(`/api/sales/long-stay/inspections/${encodeURIComponent(item.ref)}/report`, form, { headers: { "Content-Type": "multipart/form-data" } });
      clearDraft(item.ref);
      setResult({ distanceMeters: response.data.distanceMeters, flags: response.data.flags || [] });
    } catch (requestError: any) {
      setError(requestError?.response?.data?.error || "Could not send the report. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <div className="border-0 border-t border-solid border-slate-100 px-4 py-5 text-center text-[13px]">
        <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-6 w-6" aria-hidden /></span>
        <p className="m-0 mt-2 text-[15px] font-bold text-slate-900">Report sent to NoLSAF</p>
        <p className="m-0 mt-1 text-slate-600">{result.distanceMeters != null ? `You were ${result.distanceMeters} m from the listing's pin.` : "The listing has no pin; NoLSAF will check the location."}</p>
        {result.flags.length ? <p className="m-0 mt-1 inline-flex items-center gap-1.5 text-amber-800"><AlertTriangle className="h-4 w-4" />NoLSAF will look at: {result.flags.join(", ").toLowerCase().replace(/_/g, " ")}</p> : null}
        <div><button type="button" onClick={onDone} className="mt-3 inline-flex h-9 cursor-pointer items-center rounded-md border border-solid border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 [font-family:inherit]">Done</button></div>
      </div>
    );
  }

  const weak = !!position && position.accuracy > 100;
  const section = (i: number) => `border-0 border-t border-solid border-slate-100 px-4 py-3 ${isOpen(i) && states[i] !== "done" ? "bg-white" : states[i] === "done" && !isOpen(i) ? "bg-slate-50/60" : "bg-white"}`;

  const standardRow = (c: CheckItem) => {
    const v = checks[c.key];
    const id = `inspection-${item.ref}-${c.key}`;
    const line = v === "PASS" ? "border-solid border-emerald-300" : v === "FAIL" ? "border-solid border-rose-300" : v === "NA" ? "border-solid border-slate-300" : "border-dotted border-slate-300";
    return (
      <li key={c.key} className="py-2">
        <div className="flex items-center gap-2.5">
          <span id={id} className="min-w-0 max-w-[60%] shrink">
            <span className={`block text-[13px] font-medium ${v === "FAIL" ? "text-rose-700" : v ? "text-slate-900" : "text-slate-700"}`}>{SHORT[c.key] ?? c.label}</span>
            {SHORT[c.key] ? <span className="block text-[11px] leading-4 text-slate-400">{c.label}</span> : null}
          </span>
          <span className={`h-0 min-w-4 flex-1 border-0 border-t ${line}`} aria-hidden />
          <Toggle value={v} options={c.required ? ["PASS", "FAIL"] : ["PASS", "FAIL", "NA"]} onPick={(a) => answer(c.key, a)} labelledBy={id} />
        </div>
        {v === "FAIL" ? (
          <div className="mt-2 grid min-w-0 gap-2 rounded-lg bg-rose-50 p-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,11rem)]">
            <label className="grid min-w-0 gap-1 text-[11.5px] font-semibold text-rose-800">
              What did you find?
              <textarea rows={2} maxLength={300} placeholder="Describe the issue and where you found it."
                value={findings[c.key]?.note ?? ""} onChange={(event) => updateFinding(c.key, { note: event.target.value })}
                className="box-border w-full resize-y rounded-md border border-solid border-rose-200 bg-white px-2 py-1.5 text-[13px] font-normal text-slate-800 outline-none focus:border-rose-400 [font-family:inherit]" />
            </label>
            <label className="grid min-w-0 content-start gap-1 text-[11.5px] font-semibold text-rose-800">
              Link a photo
              <select value={findings[c.key]?.photoIndex ?? ""} onChange={(event) => updateFinding(c.key, { photoIndex: event.target.value === "" ? undefined : Number(event.target.value) })}
                className="box-border h-9 w-full min-w-0 rounded-md border border-solid border-rose-200 bg-white px-2 text-xs font-normal text-slate-800">
                <option value="">No photo linked</option>
                {data.photoSlots.map(({ label }, index) => <option key={label} value={index}>{index + 1}. {label}</option>)}
              </select>
            </label>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div className="border-0 border-t border-solid border-slate-100">
      <div className="flex items-center gap-3 px-4 pt-3">
        <p className="m-0 flex-1 text-[12px] font-semibold text-slate-500">On-site report</p>
        <p className="m-0 text-[13px] font-bold tabular-nums text-slate-900">{doneCount} of 4 <span className="font-normal text-slate-500">steps done</span></p>
      </div>
      <div className="flex gap-1 px-4 pb-3 pt-2" aria-hidden>
        {states.map((s, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${s === "done" ? "bg-emerald-500" : s === "current" ? "bg-amber-400" : "bg-slate-200"}`} />)}
      </div>

      {/* 1. Position */}
      <div className={section(0)}>
        <StepHead n={1} state={states[0]} title="Position at the home" onClick={() => toggleOpen(0)}
          sub={position ? `Within ${position.accuracy} m · ${inspectionDate(position.at)}` : "Stand at the home and capture"}
          right={position ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${weak ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"}`}>{weak ? "Weak signal" : "Strong signal"}</span> : null} />
        {isOpen(0) ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-10">
            <button type="button" onClick={locate} disabled={locating} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-solid border-[#02665e] bg-white px-3.5 text-sm font-semibold text-[#02665e] hover:bg-[#02665e]/5 disabled:opacity-60 [font-family:inherit]">
              {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4" />}{position ? "Capture again" : "Capture position"}
            </button>
            {weak ? <span className="text-[12px] text-amber-800">Step outside for a better signal.</span> : null}
          </div>
        ) : null}
      </div>

      {/* 2. Photos */}
      <div className={section(1)}>
        <StepHead n={2} state={states[1]} title="Photos" onClick={() => toggleOpen(1)}
          sub={`${photoCount} of ${data.photoSlots.length} · ${data.photoSlots.map((s) => s.label.toLowerCase()).join(", ")}`}
          right={!isOpen(1) && photoCount ? (
            // eslint-disable-next-line @next/next/no-img-element -- local blob preview, nothing to optimise
            <span className="flex gap-1">{thumbs.map((u, i) => u ? <img key={i} src={u} alt="" className="h-9 w-9 rounded-md object-cover" /> : <span key={i} className="h-9 w-9 rounded-md bg-slate-100" />)}</span>
          ) : null} />
        {isOpen(1) ? (
          <ul className="m-0 mt-2.5 grid list-none gap-2 p-0 pl-10 sm:grid-cols-3">
            {data.photoSlots.map(({ label, hint }, index) => (
              <li key={label} className={`flex min-w-0 flex-col overflow-hidden rounded-lg border border-solid ${photos[index] ? "border-emerald-200" : "border-slate-200"} bg-white`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview, nothing to optimise */}
                {thumbs[index] ? <img src={thumbs[index]!} alt={label} className="h-24 w-full object-cover" /> : (
                  <span className="grid h-24 w-full place-items-center bg-slate-50 text-slate-300"><Camera className="h-6 w-6" aria-hidden /></span>
                )}
                <div className="flex flex-1 flex-col p-2.5">
                  <p className="m-0 text-[12.5px] font-semibold text-slate-800">{index + 1}. {label}</p>
                  <p className="m-0 mb-2 mt-0.5 grow text-[11px] leading-4 text-slate-500">{hint}</p>
                  <div className="flex items-center gap-1.5">
                    <label className="inline-flex min-h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-solid border-slate-300 bg-white px-2.5 text-xs font-semibold text-[#02665e] hover:bg-[#02665e]/5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#02665e]">
                      <Camera className="size-4" aria-hidden />{photos[index] ? "Retake" : "Take photo"}
                      <input aria-label={`${photos[index] ? "Retake photo" : "Take photo"} for ${label}`} type="file" accept="image/*" capture="environment" className="sr-only"
                        onChange={(event) => { const file = event.target.files?.[0]; if (file) changePhoto(index, file); event.target.value = ""; }} />
                    </label>
                    {photos[index] ? (
                      <button type="button" aria-label={`Remove photo for ${label}`} onClick={() => changePhoto(index, null)}
                        className="grid size-8 cursor-pointer place-items-center rounded-md border border-solid border-slate-200 bg-white p-0 text-slate-600 hover:text-red-700">
                        <X className="size-4" aria-hidden />
                      </button>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* 3. Standards */}
      <div className={section(2)}>
        <StepHead n={3} state={states[2]} title="Standards" onClick={() => toggleOpen(2)}
          sub={failedChecks.length ? `${failedChecks.length} answered No` : "Tap Yes or No for each"}
          right={<span className="text-[13px] font-bold tabular-nums text-slate-900">{answered} of {checklist.length}</span>} />
        {isOpen(2) ? (
          <div className="mt-2 pl-10">
            {item.home.listing?.furnished && <div className="mb-3 rounded-lg border border-solid border-[#cbe5dd] bg-[#f4faf8] px-3 py-2 text-xs leading-5 text-[#164d45]">
              <strong className="block text-sm">{item.home.listing.furnished === "UNFURNISHED" ? "Unfurnished home" : item.home.listing.furnished === "SEMI" ? "Semi-furnished home" : "Furnished home"}</strong>
              <span>{item.home.listing.furnished === "UNFURNISHED" ? "Confirm no beds or movable furniture are supplied. Check any fixed fittings against the listing." : item.home.listing.furnished === "SEMI" ? "Check only the beds, furniture and appliances the owner lists as supplied. Empty bedrooms are allowed." : "Check the supplied beds and listed furniture in each bedroom."}</span>
            </div>}
            <p className="m-0 mt-1 text-[11.5px] font-semibold text-slate-500">Required home checks</p>
            <ul className="m-0 list-none divide-y divide-slate-100 p-0">{data.checklist.filter(c => c.required).map(standardRow)}</ul>
            {item.monthlyChecks?.length ? (
              <section className="mt-3 rounded-xl border border-solid border-[#cbe5dd] bg-[#f4faf8] px-3 py-2">
                <h4 className="m-0 text-sm font-semibold text-[#02665e]">Monthly amenities · {item.monthlyChecks.length}</h4>
                <p className="m-0 mt-1 text-xs text-slate-600">Check each feature in the named unit. Confirm it works and tenants can use it throughout the lease.</p>
                <ul className="m-0 list-none divide-y divide-[#dcece7] p-0">{item.monthlyChecks.map(standardRow)}</ul>
              </section>
            ) : null}
            {optional.length ? (
              <>
                <p className="m-0 mt-3 text-[11.5px] font-semibold text-slate-500">Good to know <span className="font-normal text-slate-400">· {optional.length}</span></p>
                <ul className="m-0 list-none p-0">{optional.map(standardRow)}</ul>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* 4. Verdict */}
      <div className={section(3)}>
        <StepHead n={4} state={states[3]} title="Verdict and note"
          onClick={standardsDone ? () => toggleOpen(3) : undefined}
          sub={standardsDone ? (recommendation ? `You recommend ${recommendation === "PASS" ? "pass" : "fail"}` : "Pass or fail, and what you saw") : "Opens when all standards are answered"}
          right={requiredFailed.length ? <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700"><Lock className="h-3 w-3" aria-hidden />Pass not possible</span> : !standardsDone ? <Lock className="h-4 w-4 text-slate-300" aria-hidden /> : null} />
        {standardsDone && isOpen(3) ? (
          <div className="mt-2.5 pl-10">
            <div className="inline-grid grid-flow-col auto-cols-[7rem] gap-[3px] rounded-full bg-slate-100 p-[3px]">
              <button type="button" disabled={requiredFailed.length > 0} onClick={() => setRecommendation("PASS")} aria-pressed={recommendation === "PASS"}
                className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 [font-family:inherit] ${recommendation === "PASS" ? "bg-emerald-600 text-white shadow-sm" : "bg-transparent text-slate-600"}`}>
                <CheckCircle2 className="h-4 w-4" />Pass
              </button>
              <button type="button" onClick={() => setRecommendation("FAIL")} aria-pressed={recommendation === "FAIL"}
                className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 text-sm font-semibold [font-family:inherit] ${recommendation === "FAIL" ? "bg-rose-600 text-white shadow-sm" : "bg-transparent text-slate-600"}`}>
                <XCircle className="h-4 w-4" />Fail
              </button>
            </div>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="What you saw, who you met, and anything the tenant should know"
              className="mt-2.5 block min-h-20 w-full resize-y rounded-lg border border-solid border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#02665e] [font-family:inherit]" />
            <p className="m-0 mt-1 text-[11.5px] text-slate-500">You earn the same fee for a pass or a fail. Report what you see.</p>
          </div>
        ) : null}
      </div>

      {error ? <p role="alert" className="m-0 border-0 border-t border-solid border-rose-100 bg-rose-50 px-4 py-2 text-[13px] text-rose-700">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2 border-0 border-t border-solid border-slate-100 bg-slate-50/60 px-4 py-3">
        <span className="min-w-0 flex-1 text-[11.5px] text-slate-500">Answers are saved on this phone as you go. Photos are not, so retake them after closing.</span>
        <button type="button" disabled={busy} onClick={onCancel} className="inline-flex h-10 cursor-pointer items-center rounded-md border border-solid border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 [font-family:inherit]">Save and close</button>
        <button type="button" disabled={busy || doneCount < 4} onClick={submit} className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-4 text-sm font-semibold text-white hover:bg-[#014e47] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 [font-family:inherit]">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />}{busy ? "Sending photos" : "Send report"}
        </button>
      </div>
    </div>
  );
}

/* ---------- submitted reports ---------- */

/** A sent report with its Sent, Review, Fee track. */
function ReportRow({ item }: { item: Inspection }) {
  const reviewed = item.status === "PASSED" || item.status === "FAILED";
  const middle = item.status === "PASSED" ? { label: "Passed", tone: "text-emerald-700", line: "bg-emerald-400" }
    : item.status === "FAILED" ? { label: "Failed", tone: "text-rose-700", line: "bg-rose-300" }
    : { label: "Review", tone: "text-sky-700", line: "bg-sky-400" };
  const feePaid = reviewed && !!item.feeAmount;
  return (
    <div className="grid grid-cols-1 items-center gap-2.5 px-4 py-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.2fr)_auto] sm:gap-4">
      <div className="min-w-0">
        <p className="m-0 truncate text-[13.5px] font-semibold text-slate-900">{item.home.title || "Long-stay home"}</p>
        <p className="m-0 mt-0.5 truncate text-[12px] text-slate-500">{rentLine(item)}</p>
        {item.reviewNote ? <p className="m-0 mt-0.5 truncate text-[12px] text-slate-600" title={item.reviewNote}>NoLSAF: {item.reviewNote}</p> : null}
      </div>
      <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" aria-label={`Sent, ${middle.label}, fee ${feePaid ? "earned" : "pending"}`}>
        <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Sent</span>
        <span className={`h-0.5 min-w-3 flex-1 rounded-full ${middle.line}`} aria-hidden />
        <span className={`inline-flex items-center gap-1 ${middle.tone}`}>{reviewed ? (item.status === "PASSED" ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <XCircle className="h-3.5 w-3.5" aria-hidden />) : <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}{middle.label}</span>
        <span className={`h-0.5 min-w-3 flex-1 rounded-full ${feePaid ? "bg-emerald-400" : "bg-slate-200"}`} aria-hidden />
        <span className={`inline-flex items-center gap-1 ${feePaid ? "text-emerald-700" : "text-slate-400"}`}>{feePaid ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : null}Fee</span>
      </div>
      <div className="sm:text-right">
        {feePaid ? (
          <>
            <p className="m-0 text-[13.5px] font-bold tabular-nums text-emerald-700">{tzs(item.feeAmount!)}</p>
            <p className="m-0 text-[11px] text-slate-500">{item.reviewedAt ? inspectionDate(item.reviewedAt) : "Earned"}</p>
          </>
        ) : (
          <>
            <span className="inline-block rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">With NoLSAF</span>
            {item.submittedAt ? <p className="m-0 mt-0.5 text-[11px] text-slate-500">Sent {inspectionDate(item.submittedAt)}</p> : null}
          </>
        )}
      </div>
    </div>
  );
}
