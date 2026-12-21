"use client";

/**
 * Move-in day and after (docs/LONG_STAY_RENTALS.md section 3.3 steps 6 and 7,
 * milestone 7). Each side confirms once; a problem opens a dispute that
 * freezes the tenancy for NoLSAF. The server decides what counts as let.
 */
import { useRef, useState } from "react";
import { AlertTriangle, Camera, Check, CheckCircle2, Clock3, Home, Loader2, Lock, PhoneCall, ShieldCheck, Siren, Wrench } from "lucide-react";
import apiClient from "@/lib/apiClient";

function MoveInCheckbox({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-slate-900">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-md border-2 border-solid border-slate-500 bg-white text-white peer-checked:border-[#00665e] peer-checked:bg-[#00665e] peer-focus-visible:ring-2 peer-focus-visible:ring-teal-700 peer-focus-visible:ring-offset-2">
        {checked && <Check className="size-4" strokeWidth={3.5} />}
      </span>
      {label}
    </label>
  );
}

type Side = "TENANT" | "LANDLORD";
export type MoveInView = {
  events?: Array<{ by: string; type: string; at: string; photos?: string[] }>;
  ref: string;
  status: string;
  money: { currency: string; balanceDue: number } | null;
  moveIn?: { acceptsLateHandover?: boolean; landlordBalanceMethod?: string | null; tenantBalanceMethod?: string | null; landlordConfirmedAt: string | null; tenantConfirmedAt: string | null; landlordBalanceAmount: number | null; tenantBalanceAmount: number | null; confirmedAt: string | null; confirmedBy: string | null; balanceMismatch: boolean };
  payout?: { status: string; releasedAt: string | null } | null;
  /** Report a problem: reasons this side can pick now, and its own reports. */
  problems?: {
    reasons: Array<{ code: string; label: string; severity: Severity }>;
    emergencyNumber: string;
    mine: Array<{ label: string; severity?: Severity; at: string; held: boolean; closed: boolean; outcome: string | null }>;
  };
};
type Severity = "ISSUE" | "HOLD" | "EMERGENCY";

/** What picking a reason does, said once, short. */
const CONSEQUENCE: Record<Severity, string> = {
  ISSUE: "Nothing is frozen. NoLSAF follows it up with both of you.",
  HOLD: "The tenancy and the first month are frozen until NoLSAF decides.",
  EMERGENCY: "NoLSAF is alerted at once. If anyone is in danger, call the police first.",
};

function money(value: number | null | undefined, currency: string) {
  return `${currency} ${Number(value ?? 0).toLocaleString("en-US", { maximumFractionDigits: currency === "TZS" ? 0 : 2 })}`;
}
function day(iso: string | null | undefined) {
  return iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : "";
}

const btn = "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3.5 text-sm font-semibold disabled:opacity-50 [font-family:inherit]";
const primary = `${btn} border-0 bg-[#02665e] text-white hover:bg-[#014e47]`;
const outline = `${btn} border border-solid border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;

export default function MoveInPanel({ side, view, base, onChanged }: { side: Side; view: MoveInView; base: string; onChanged: () => Promise<void> | void }) {
  const m = view.money;
  const mi = view.moveIn;
  const ref = encodeURIComponent(view.ref);
  const [amount, setAmount] = useState("");
  const [saved, setSaved] = useState(false);
  const [method, setMethod] = useState<"BANK" | "MOBILE_MONEY" | "">("");
  const [keys, setKeys] = useState(false);
  const [asListed, setAsListed] = useState(false);
  const [problem, setProblem] = useState(false);
  const [reason, setReason] = useState("");
  const [code, setCode] = useState("");
  const [reported, setReported] = useState<Severity | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!m || !mi) return null;
  const mine = side === "TENANT" ? mi.tenantConfirmedAt : mi.landlordConfirmedAt;
  const theirs = side === "TENANT" ? mi.landlordConfirmedAt : mi.tenantConfirmedAt;
  const late = Boolean(mi.acceptsLateHandover && ["ACTIVE", "ENDING", "OVERDUE"].includes(view.status));
  const closed = ["ENDED", "CANCELLED"].includes(view.status);
  const canConfirm = (view.status === "MOVE_IN" || late) && !mine && !saved;
  const zero = /^0+(?:[.]0+)?$/.test(amount.trim());
  const mismatch = mi.balanceMismatch || [mi.landlordBalanceAmount, mi.tenantBalanceAmount]
    .some(value => value != null && value !== m.balanceDue);
  const confirmed = Number(Boolean(mine)) + Number(Boolean(theirs));
  const tenant = side === "TENANT";
  const declarations = [
    { label: tenant ? "Your payment" : "Tenant payment", self: tenant, at: mi.tenantConfirmedAt, value: mi.tenantBalanceAmount, via: mi.tenantBalanceMethod },
    { label: tenant ? "Owner receipt" : "Your receipt", self: !tenant, at: mi.landlordConfirmedAt, value: mi.landlordBalanceAmount, via: mi.landlordBalanceMethod },
  ];
  const locked = !canConfirm && ((!mine && !saved) || view.status === "DISPUTED");
  const waiting = view.status === "MOVE_IN" && mine && !theirs;
  const unavailable = closed ? "This booking is closed." : view.status === "DISPUTED"
    ? "Confirmation is paused while NoLSAF reviews the dispute. You can still add evidence."
    : view.status === "RESERVED" ? "Confirmation opens on move-in day." : "Contact NoLSAF to check the handover record.";
  const reasons = view.problems?.reasons ?? [];
  const picked = reasons.find((r) => r.code === code) ?? null;
  const police = view.problems?.emergencyNumber ?? "112";
  const canDispute = view.problems ? reasons.length > 0 : ["RESERVED", "MOVE_IN", "ACTIVE", "ENDING", "OVERDUE"].includes(view.status);
  const myReports = view.problems?.mine ?? [];
  const openCount = myReports.filter((r) => !r.closed).length;
  const openDanger = myReports.some((r) => !r.closed && r.severity === "EMERGENCY");
  const canReport = !closed && canDispute;
  const submitProblem = async () => {
    if (!picked) return;
    if (await post("dispute", "dispute", { code: picked.code, note: reason.trim() })) {
      setReported(picked.severity);
      setProblem(false);
      setCode("");
      setReason("");
    }
  };
  const canPhoto = ["MOVE_IN", "ACTIVE", "ENDING", "DISPUTED"].includes(view.status);

  const post = async (key: string, path: string, body: unknown) => {
    setBusy(key);
    setError("");
    try {
      await apiClient.post(`${base}/tenancies/${ref}/${path}`, body);
      if (key === "confirm") setSaved(true);
      await onChanged();
      return true;
    } catch (requestError: any) {
      setError(requestError?.response?.data?.error || "Could not save. Try again.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const confirm = () => {
    if (!canConfirm || busy) return;
    if (!/^[0-9]+(?:[.][0-9]+)?$/.test(amount.trim())) { setError("Enter the actual balance, including zero if no money changed hands."); return; }
    if (!zero && !method) { setError("Choose how the balance was paid."); return; }
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 0) { setError("Enter the amount."); return; }
    if (side === "TENANT" && !(keys && asListed)) { setError("Tick both boxes, or report a problem instead."); return; }
    const payment = { balanceAmount: value, method: zero ? "NONE" : method };
    void post("confirm", "move-in/confirm", side === "TENANT" ? { ...payment, keysReceived: true, matchesListing: true } : payment);
  };

  const photoCount = (view.events ?? []).reduce((count, event) =>
    event.type === "CONDITION_PHOTOS" && event.by === "YOU" ? count + (event.photos?.length ?? 0) : count, 0);

  const uploadPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const picked = Array.from(files);
    if (fileRef.current) fileRef.current.value = "";
    if (picked.length > 12) { setError("Choose up to 12 photos at a time."); return; }
    if (picked.some((f) => !["image/jpeg", "image/png"].includes(f.type) || f.size > 2 * 1024 * 1024)) { setError("Use JPG or PNG photos up to 2MB each."); return; }
    setUploading(true);
    setError("");
    try {
      const urls: string[] = [];
      for (const file of picked) {
        const form = new FormData();
        form.append("file", file);
        form.append("folder", "uploads");
        const uploaded = (await apiClient.post("/api/uploads/cloudinary/upload?folder=uploads", form, { headers: { "Content-Type": "multipart/form-data" } })).data as { secure_url: string };
        urls.push(uploaded.secure_url);
      }
      await post("photos", "photos", { urls });
    } catch {
      setError("Could not upload the photos. Try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3">
      <section aria-label="Handover and settlement" className="@container overflow-hidden rounded-md border border-solid border-neutral-200 bg-white">
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <h3 className="m-0 flex items-center gap-2 text-sm font-bold text-neutral-950"><Home className="size-4 text-teal-700" aria-hidden />Handover &amp; settlement</h3>
          <span role="status" className={"text-xs font-semibold tabular-nums " + (mismatch ? "text-amber-800" : "text-teal-800")}>
            {confirmed} of 2 confirmed
          </span>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-0 border-y border-solid border-teal-100 bg-[#f1f8f6] px-4 py-3">
          <div>
            <p className="m-0 text-[13px] font-semibold text-teal-950">Move-in balance</p>
            <p className="m-0 text-xs text-teal-800">{m.balanceDue === 0 ? "No balance due" : "Direct payment to owner"}</p>
          </div>
          <strong className="break-all text-lg font-bold tabular-nums tracking-tight text-teal-950">{money(m.balanceDue, m.currency)}</strong>
        </div>
        <ol className="m-0 list-none px-4 py-1">
          {declarations.map((entry, index) => {
            const differs = entry.value != null && entry.value !== m.balanceDue;
            const Icon = differs ? AlertTriangle : entry.at ? Check : closed ? Lock : Clock3;
            const methodLabel = entry.via === "BANK" ? "Bank transfer" : entry.via === "MOBILE_MONEY" ? "Mobile money" : entry.via === "NONE" ? "No payment" : "";
            return (
              <li key={entry.label} className="relative flex items-center gap-3">
                <span aria-hidden className={"absolute left-3 h-1/2 w-px " + (index === 0 ? "bottom-0 " : "top-0 ") + (mismatch ? "bg-amber-300" : confirmed === 2 ? "bg-teal-500" : "bg-slate-300")} />
                <span aria-hidden className={"relative grid size-6 shrink-0 place-items-center rounded-full ring-2 ring-white " +
                  (differs ? "bg-amber-100 text-amber-900" : entry.at ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-500")}>
                  <Icon className="size-3.5" strokeWidth={2.5} />
                </span>
                <div className={"flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-3 " +
                  (index === 0 ? "border-0 border-b border-solid border-neutral-100" : "")}>
                  <div>
                    <p className="m-0 text-[13px] font-semibold text-neutral-900">{entry.label}</p>
                    {entry.at && <p className="mb-0 mt-0.5 text-xs text-slate-600">
                      <span className="sr-only">Confirmed </span>{[day(entry.at), methodLabel].filter(Boolean).join(" · ")}
                    </p>}
                  </div>
                  {entry.at ? (
                    <strong className={"ml-auto break-all text-sm tabular-nums " + (differs ? "text-amber-800" : "text-neutral-950")}>
                      {entry.value == null ? "Confirmed" : money(entry.value, m.currency)}
                    </strong>
                  ) : (
                    <span className="ml-auto rounded bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
                      {closed ? "Not recorded" : entry.self && saved ? "Saved" : entry.self && canConfirm ? "Confirm below" : "Pending"}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {(locked || mismatch || waiting || (!tenant && (mi.confirmedAt || (mine && canReport)))) && (
          <div className="space-y-1 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 text-xs leading-5 text-neutral-600" role="status">
            {!tenant && mi.confirmedAt && <p className="m-0 font-medium text-neutral-800">
              {mi.confirmedBy === "ADMIN" ? "NoLSAF confirmed move-in" : mi.confirmedBy === "BOTH" ? "Both parties confirmed move-in" : mi.confirmedBy?.startsWith("AUTO_") ? "Move-in confirmed automatically after 72 hours" : "Move-in recorded"} · {day(mi.confirmedAt)}
            </p>}
            {!tenant && late && confirmed < 2 && <p className="m-0">Pending confirmations won’t change the move-in date.</p>}
            {waiting && <p className="m-0">Move-in is confirmed automatically if the {tenant ? "owner" : "tenant"} does not respond within 72 hours.</p>}
            {locked && <p className="m-0 flex items-center gap-2"><Lock aria-hidden className="size-3.5 shrink-0" />{unavailable}</p>}
            {locked && !mine && !saved && <button type="button" disabled className={outline}>Confirm move-in</button>}
            {mismatch && <p className="m-0 font-medium text-amber-800">The recorded amount differs from the lease balance. Report any error to NoLSAF.</p>}
            {!tenant && mine && canReport && <p className="m-0">Use Report a problem to request a correction.</p>}
          </div>
        )}
        {canConfirm && (
          <div className="border-0 border-t border-solid border-neutral-200 px-4 py-3">
            <p className="m-0 text-[13px] font-semibold text-slate-900">{tenant ? "Confirm your handover" : "Confirm your receipt"}</p>
            <div className="mt-2 grid gap-2 @lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600">Amount ({m.currency})</span>
                <input value={amount} placeholder={tenant ? "Amount paid" : "Amount received"} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="h-9 w-full rounded-md border border-solid border-slate-300 px-3 text-sm outline-none focus:border-[#02665e]" />
              </label>
              <div>
                <span className="mb-1 block text-xs font-semibold text-slate-600">Paid by</span>
                {zero ? <p className="m-0 py-2 text-xs text-neutral-600">No balance payment</p> : <div className="grid grid-cols-2 gap-1.5">
                  {([["BANK", "Bank transfer"], ["MOBILE_MONEY", "Mobile money"]] as const).map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={method === key} onClick={() => setMethod(key)}
                      className={`h-9 cursor-pointer rounded-md border border-solid text-[13px] font-semibold [font-family:inherit] ${method === key ? "border-[#02665e] bg-[#02665e]/5 text-[#02665e]" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>{label}</button>
                  ))}
                </div>}
              </div>
            </div>
            {side === "TENANT" ? (
              <div className="mt-2">
                <MoveInCheckbox checked={keys} onChange={setKeys} label="I received the keys." />
                <MoveInCheckbox checked={asListed} onChange={setAsListed} label="The home matches the listing." />
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {amount.trim() && Number.isFinite(Number(amount)) && Number(amount) !== m.balanceDue && <p className="m-0 w-full text-xs font-medium text-amber-800">This differs from the lease balance. Confirm only the actual amount.</p>}
              <button type="button" disabled={Boolean(busy) || problem || uploading} onClick={confirm} className={primary}>
                {busy === "confirm" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} {late ? "Save my confirmation" : "Confirm move-in"}
              </button>
              {problem && <span className="self-center text-xs text-neutral-600">Finish or close the problem report first.</span>}
            </div>
          </div>
        )}
      </section>

      {/* Problem */}
      {problem && view.problems ? (
        <div className="overflow-hidden rounded-lg border border-solid border-slate-200 bg-white">
          {/* 1. What is it: one reason from the list */}
          <div className="p-3">
            <p className="m-0 text-[13px] font-semibold text-slate-900">What is the problem?</p>
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2" role="radiogroup" aria-label="Problem">
              {reasons.map((r) => {
                const on = r.code === code;
                const tone = r.severity === "EMERGENCY"
                  ? on ? "border-red-600 bg-red-600 text-white" : "border-red-200 bg-red-50/60 text-red-800 hover:border-red-400"
                  : on ? "border-[#02665e] bg-[#02665e]/[0.06] text-[#02665e] ring-1 ring-[#02665e]" : "border-slate-200 bg-white text-slate-800 hover:border-slate-300";
                const Icon = r.severity === "EMERGENCY" ? Siren : r.severity === "HOLD" ? Lock : Wrench;
                return (
                  <button key={r.code} type="button" role="radio" aria-checked={on} onClick={() => setCode(r.code)}
                    className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-solid px-2.5 py-2 text-left text-[13px] font-semibold transition [font-family:inherit] ${tone}`}>
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />{r.label}
                  </button>
                );
              })}
            </div>
          </div>

          {picked ? (
            <div className={`border-0 border-t border-solid p-3 ${picked.severity === "EMERGENCY" ? "border-red-100 bg-red-50/50" : "border-slate-100 bg-slate-50/60"}`}>
              {picked.severity === "EMERGENCY" ? (
                <a href={`tel:${police}`} className="mb-2.5 flex h-11 items-center justify-center gap-2 rounded-md bg-red-600 text-[14px] font-bold text-white no-underline hover:bg-red-700">
                  <PhoneCall className="h-4 w-4" aria-hidden />Call the police {police}
                </a>
              ) : null}
              <p className={`m-0 flex items-center gap-1.5 text-[12.5px] font-medium ${picked.severity === "HOLD" ? "text-amber-800" : picked.severity === "EMERGENCY" ? "text-red-800" : "text-slate-600"}`}>
                {picked.severity === "HOLD" ? <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden /> : picked.severity === "EMERGENCY" ? <Siren className="h-3.5 w-3.5 shrink-0" aria-hidden /> : <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                {CONSEQUENCE[picked.severity]}
              </p>
              {/* 2. A short account in their words */}
              <label htmlFor="dispute-reason" className="mt-2.5 block text-[12.5px] font-semibold text-slate-700">In a few words, what happened?</label>
              <textarea id="dispute-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2}
                className="mt-1 w-full resize-y rounded-md border border-solid border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#02665e] [font-family:inherit]" />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" disabled={reason.trim().length < 10 || busy === "dispute"} onClick={() => void submitProblem()}
                  className={`${btn} border-0 text-white ${picked.severity === "ISSUE" ? "bg-[#02665e] hover:bg-[#014e47]" : "bg-red-600 hover:bg-red-700"}`}>
                  {busy === "dispute" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Report to NoLSAF
                </button>
                <button type="button" onClick={() => { setProblem(false); setCode(""); }} className={outline}>Back</button>
                <span className="ml-auto text-[11.5px] tabular-nums text-slate-400">{reason.trim().length}/500</span>
              </div>
            </div>
          ) : (
            <div className="border-0 border-t border-solid border-slate-100 px-3 py-2">
              <button type="button" onClick={() => setProblem(false)} className={outline}>Back</button>
            </div>
          )}
        </div>
      ) : problem ? (
        // Older API without the reason list: the free-text report.
        <div className="rounded-md border border-solid border-red-200 bg-red-50/40 p-3">
          <label htmlFor="dispute-reason" className="block text-[13px] font-semibold text-red-800">What is wrong?</label>
          <textarea id="dispute-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000}
            className="mt-1.5 min-h-20 w-full resize-y rounded-md border border-solid border-red-200 bg-white px-3 py-2 text-sm outline-none focus:border-red-400 [font-family:inherit]" />
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={reason.trim().length < 10 || busy === "dispute"} onClick={async () => { if (await post("dispute", "dispute", { reason: reason.trim() })) setProblem(false); }} className={`${btn} border-0 bg-red-600 text-white hover:bg-red-700`}>Report to NoLSAF</button>
            <button type="button" onClick={() => setProblem(false)} className={outline}>Back</button>
          </div>
        </div>
      ) : null}

      {/* Problems: report button, the just-reported note and every report with where it stands, in one card */}
      {!problem ? (
        <section aria-label="Problems" className={`overflow-hidden rounded-lg border border-solid bg-white ${reported === "EMERGENCY" || openDanger ? "border-red-200" : "border-slate-200"}`}>
          <header className="flex items-center gap-2 px-3 py-2.5">
            <span className={`grid size-7 shrink-0 place-items-center rounded-md ${openDanger ? "bg-red-50 text-red-600" : "bg-slate-100 text-slate-500"}`}><AlertTriangle className="h-3.5 w-3.5" aria-hidden /></span>
            <p className="m-0 min-w-0 flex-1 text-[13px] font-semibold text-slate-900">
              Problems{myReports.length ? <span className="ml-1.5 font-normal text-slate-500">{openCount ? `${openCount} open` : "all closed"}</span> : null}
            </p>
            {canReport ? (
              <button type="button" disabled={Boolean(busy)} onClick={() => { setProblem(true); setReported(null); }} className={`${btn} h-8 border border-solid border-red-200 bg-white px-2.5 text-red-700 hover:bg-red-50`}>Report a problem</button>
            ) : <span className="text-xs text-neutral-500">{closed ? "Booking closed" : "No further reports available at this stage"}</span>}
          </header>

          {/* Just reported: in danger, the police number stays one tap away */}
          {reported ? (
            <div className={`flex flex-col gap-2 border-0 border-t border-solid px-3 py-2.5 text-[13px] sm:flex-row sm:items-center ${reported === "EMERGENCY" ? "border-red-100 bg-red-50 text-red-900" : "border-emerald-100 bg-emerald-50 text-emerald-900"}`}>
              <span className="flex min-w-0 flex-1 items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{reported === "HOLD" ? "Reported. Everything is on hold while NoLSAF talks to both of you." : reported === "EMERGENCY" ? "Reported. NoLSAF has been alerted and will call you." : "Reported. NoLSAF will follow it up with both of you."}</span>
              {reported === "EMERGENCY" ? <a href={`tel:${police}`} className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md bg-red-600 px-3 text-[13px] font-bold text-white no-underline hover:bg-red-700"><PhoneCall className="h-3.5 w-3.5" aria-hidden />Police {police}</a> : null}
            </div>
          ) : null}

          {myReports.length ? (
            <ul className="m-0 list-none divide-y divide-slate-100 border-0 border-t border-solid border-slate-100 p-0">
              {myReports.map((r, i) => {
                const danger = r.severity === "EMERGENCY";
                const Icon = danger ? Siren : r.held ? Lock : Wrench;
                const pill = r.closed ? "bg-emerald-50 text-emerald-800" : r.held ? "bg-amber-50 text-amber-800" : danger ? "bg-red-50 text-red-700" : "bg-sky-50 text-sky-800";
                return (
                  <li key={r.at + i} className="flex items-start gap-2.5 px-3 py-2.5">
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${r.closed ? "text-slate-400" : danger ? "text-red-600" : r.held ? "text-amber-600" : "text-sky-600"}`} aria-hidden />
                    <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
                      <div className="min-w-0 sm:flex-1">
                        <p className={`m-0 text-[13px] font-semibold ${r.closed ? "text-slate-600" : "text-slate-900"}`}>{r.label}</p>
                        <p className="m-0 text-[11.5px] text-slate-500">{day(r.at)}</p>
                      </div>
                      <span className={`mt-1 inline-flex w-fit max-w-full rounded-full px-2 py-0.5 text-[11.5px] font-semibold sm:mt-0 ${pill}`}>
                        {r.closed ? r.outcome ?? "Closed" : r.held ? "On hold" : "Following up"}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      ) : null}

      {/* Condition photos */}
      {canPhoto ? (
        <div className="flex flex-col gap-2 rounded-lg border border-solid border-slate-200 px-3 py-2.5 sm:flex-row sm:items-center">
          <input ref={fileRef} type="file" accept="image/jpeg,image/png" multiple className="hidden" onChange={(e) => void uploadPhotos(e.target.files)} />
          <div role="status" className="min-w-0 flex-1">
            <p className={`m-0 flex items-center gap-1.5 text-[13px] font-semibold ${photoCount ? "text-[#02665e]" : "text-slate-900"}`}>
              {photoCount ? <CheckCircle2 className="size-4 shrink-0" aria-hidden /> : <Camera className="size-4 shrink-0 text-slate-500" aria-hidden />}
              {photoCount ? `${photoCount} condition ${photoCount === 1 ? "photo" : "photos"} saved` : "Condition photos"}
            </p>
            <p className="m-0 mt-0.5 text-[11.5px] text-slate-500">JPG or PNG, up to 12 at a time, 2 MB each. Kept in tenancy history.</p>
          </div>
          <button type="button" disabled={uploading || busy === "photos"} onClick={() => fileRef.current?.click()} className={`${outline} w-full shrink-0 sm:w-auto`}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} {uploading ? "Saving photos…" : photoCount ? "Add more" : "Add photos"}
          </button>
        </div>
      ) : <p className="m-0 flex items-center gap-2 rounded-md border border-solid border-neutral-200 p-3 text-xs text-neutral-600">
        <Camera className="size-4" aria-hidden />Condition photos · {closed ? "Uploads closed. See booking activity for saved photos." : "Uploads open at move-in."}
      </p>}

      {error ? <p role="alert" className="m-0 text-[13px] text-red-700">{error}</p> : null}
    </div>
  );
}
