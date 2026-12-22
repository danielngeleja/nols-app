"use client";

/**
 * Move-in day and after (docs/LONG_STAY_RENTALS.md section 3.3 steps 6 and 7,
 * milestone 7). Each side confirms once; a problem opens a dispute that
 * freezes the tenancy for NoLSAF. The server decides what counts as let.
 */
import { useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Camera, Check, CheckCircle2, Clock3, Loader2, Lock, PhoneCall, ShieldCheck, Siren, Wrench } from "lucide-react";
import apiClient from "@/lib/apiClient";
import DisputeCard, { type DisputeView } from "./DisputeCard";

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
  /** The problem NoLSAF is deciding, while the booking is frozen. */
  dispute?: DisputeView | null;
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

const btn = "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold disabled:opacity-50 [font-family:inherit]";
const primary = `${btn} border-0 bg-[#02665e] text-white hover:bg-[#014e47]`;
const outline = `${btn} border border-solid border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;

export default function MoveInPanel({ side, view, base, onChanged, children }: { side: Side; view: MoveInView; base: string; onChanged: () => Promise<void> | void; /** Shown under the photos and problems (notice and move-out). */ children?: ReactNode }) {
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
  const [photoError, setPhotoError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [allPhotos, setAllPhotos] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!m || !mi) return <>{children}</>;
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
    { label: tenant ? "You paid" : "Tenant paid", self: tenant, at: mi.tenantConfirmedAt, value: mi.tenantBalanceAmount, via: mi.tenantBalanceMethod },
    { label: tenant ? "Landlord received" : "You received", self: !tenant, at: mi.landlordConfirmedAt, value: mi.landlordBalanceAmount, via: mi.landlordBalanceMethod },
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

  const photos = (view.events ?? []).filter((event) => event.type === "CONDITION_PHOTOS")
    .flatMap((event) => (event.photos ?? []).map((src) => ({ src, by: event.by, at: event.at })));
  // Tenant first, then landlord, on both pages, so the two sides always compare the same way.
  const photoGroups = [
    { key: "tenant", label: tenant ? "Your photos" : "Tenant's photos", items: photos.filter((photo) => (photo.by === "YOU") === tenant) },
    { key: "landlord", label: tenant ? "Landlord's photos" : "Your photos", items: photos.filter((photo) => (photo.by === "YOU") !== tenant) },
  ].filter((group) => group.items.length);

  const uploadPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const picked = Array.from(files);
    setPhotoError("");
    if (fileRef.current) fileRef.current.value = "";
    if (picked.length > 12) { setPhotoError("Choose up to 12 photos at a time."); return; }
    if (picked.some((f) => !["image/jpeg", "image/png"].includes(f.type) || f.size > 2 * 1024 * 1024)) { setPhotoError("Use JPG or PNG photos up to 2 MB each."); return; }
    setUploading(true);
    try {
      const urls: string[] = [];
      for (const file of picked) {
        const form = new FormData();
        form.append("file", file);
        form.append("folder", "uploads");
        const uploaded = (await apiClient.post("/api/uploads/cloudinary/upload?folder=uploads", form, { headers: { "Content-Type": "multipart/form-data" } })).data as { secure_url: string };
        urls.push(uploaded.secure_url);
      }
      await apiClient.post(`${base}/tenancies/${ref}/photos`, { urls });
      await onChanged();
    } catch (requestError: any) {
      const reason = requestError?.config?.url?.endsWith("/photos") ? requestError?.response?.data?.error : null;
      setPhotoError(reason || "Could not upload the photos. Try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="@container">
      <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <section aria-label="Move-in payment" className="@container min-w-0 overflow-hidden rounded-xl border border-solid border-slate-200 bg-white">
        <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 @lg:px-5">
          <div>
            <h3 className="m-0 text-[15px] font-bold text-slate-950">Move-in payment</h3>
            <p className="m-0 mt-0.5 text-[13px] text-slate-600">{m.balanceDue === 0 ? "No balance was due" : tenant ? "Paid directly to the landlord" : "Paid directly to you"}</p>
          </div>
          <span role="status" className={"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold " + (mismatch ? "bg-amber-50 text-amber-900" : confirmed === 2 ? "bg-[#e6f3ef] text-[#02665e]" : "bg-slate-100 text-slate-700")}>
            {mismatch ? <AlertTriangle className="size-3.5" aria-hidden /> : confirmed === 2 ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : <Clock3 className="size-3.5" aria-hidden />}
            {mismatch ? "Amounts differ" : confirmed === 2 ? "Amounts match" : `${confirmed} of 2 confirmed`}
          </span>
        </header>
        <p className="m-0 px-4 pt-3 text-3xl font-bold tabular-nums tracking-tight text-slate-950 [overflow-wrap:anywhere] @lg:px-5">{money(m.balanceDue, m.currency)}</p>
        {/* What the tenant says they paid, joined to what the landlord says they received */}
        <div className="relative mx-4 my-4 grid gap-2 @md:grid-cols-2 @lg:mx-5">
          {declarations.map((entry) => {
            const differs = entry.value != null && entry.value !== m.balanceDue;
            const methodLabel = entry.via === "BANK" ? "Bank transfer" : entry.via === "MOBILE_MONEY" ? "Mobile money" : entry.via === "NONE" ? "No payment" : "";
            return (
              <div key={entry.label} className={"min-w-0 rounded-lg px-4 py-3.5 @md:last:pl-7 " + (differs ? "bg-amber-50" : entry.at ? "bg-[#f0f8f5]" : "bg-slate-50")}>
                <p className="m-0 text-[13px] text-slate-600">{entry.label}</p>
                <p className={"m-0 mt-0.5 text-base font-semibold tabular-nums [overflow-wrap:anywhere] " + (differs ? "text-amber-900" : entry.at ? "text-slate-950" : "text-slate-600")}>
                  {entry.at ? entry.value == null ? "Confirmed" : money(entry.value, m.currency) : closed ? "Not recorded" : entry.self && saved ? "Saved" : entry.self && canConfirm ? "Confirm below" : "Not confirmed yet"}
                </p>
                {entry.at && <p className="m-0 mt-0.5 text-[13px] text-slate-600">{[day(entry.at), methodLabel].filter(Boolean).join(" · ")}</p>}
              </div>
            );
          })}
          <span aria-hidden className={"absolute left-1/2 top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-4 border-solid border-white " + (mismatch ? "bg-amber-400 text-amber-950" : confirmed === 2 ? "bg-[#02665e] text-white" : "bg-slate-200 text-slate-600")}>
            {mismatch ? <AlertTriangle className="size-3.5" /> : confirmed === 2 ? <Check className="size-4" strokeWidth={3} /> : <Clock3 className="size-3.5" />}
          </span>
        </div>
        {(locked || mismatch || waiting || (!tenant && (mi.confirmedAt || (mine && canReport)))) && (
          <div className="space-y-1 border-0 border-t border-solid border-slate-100 px-4 py-3 text-[13px] leading-5 text-slate-600 @lg:px-5" role="status">
            {!tenant && mi.confirmedAt && <p className="m-0 flex items-center gap-2 font-medium text-slate-900"><ShieldCheck className="size-4 shrink-0 text-[#02665e]" aria-hidden />
              {mi.confirmedBy === "ADMIN" ? "NoLSAF confirmed move-in" : mi.confirmedBy === "BOTH" ? "You both confirmed move-in" : mi.confirmedBy?.startsWith("AUTO_") ? "Move-in confirmed automatically after 72 hours" : "Move-in recorded"}, {day(mi.confirmedAt)}
            </p>}
            {!tenant && late && confirmed < 2 && <p className="m-0">Confirming now does not change the move-in date.</p>}
            {waiting && <p className="m-0">Move-in is confirmed automatically if the {tenant ? "landlord" : "tenant"} does not respond within 72 hours.</p>}
            {locked && <p className="m-0 flex items-center gap-2"><Lock aria-hidden className="size-3.5 shrink-0" />{unavailable}</p>}
            {mismatch && <p className="m-0 font-medium text-amber-900">The recorded amount differs from the lease.</p>}
            {(mismatch || (!tenant && mine)) && canReport && !problem && <button type="button" disabled={Boolean(busy)} onClick={() => { setProblem(true); setReported(null); }} className="cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] hover:underline [font-family:inherit]">Wrong amount? Ask for a correction</button>}
          </div>
        )}
        {canConfirm && (
          <div className="border-0 border-t border-solid border-slate-100 px-4 py-4 @lg:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="m-0 text-sm font-bold text-slate-950">{tenant ? "Confirm what you paid" : "Confirm what you received"}</p>
              {m.balanceDue > 0 && <button type="button" onClick={() => setAmount(String(m.balanceDue))} className="cursor-pointer rounded-full border-0 bg-[#e6f3ef] px-3 py-1.5 text-xs font-semibold text-[#02665e] hover:bg-[#d6ebe4] [font-family:inherit]">Full amount, {money(m.balanceDue, m.currency)}</button>}
            </div>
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

      <div className="min-w-0 space-y-4">
      {/* Problem */}
      {problem && view.problems ? (
        <div className="@container overflow-hidden rounded-xl border border-solid border-slate-200 bg-white">
          {/* 1. What is it: one reason from the list */}
          <div className="p-3">
            <p className="m-0 text-[13px] font-semibold text-slate-900">What is the problem?</p>
            <div className="mt-2 grid gap-1.5 @md:grid-cols-2" role="radiogroup" aria-label="Problem">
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

      {view.dispute ? <DisputeCard dispute={view.dispute} url={`${base}/tenancies/${ref}/dispute/reply`} onChanged={onChanged} /> : null}

      {/* Problems: report button, the just-reported note and every report with where it stands, in one card */}
      {!problem ? (
        <section aria-label="Problems" className={`overflow-hidden rounded-xl border border-solid bg-white ${reported === "EMERGENCY" || openDanger ? "border-red-200" : "border-slate-200"}`}>
          <header className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1 basis-32">
              <h3 className="m-0 text-[15px] font-bold text-slate-950">Problems</h3>
              <p className="m-0 mt-0.5 text-[13px] text-slate-600">{myReports.length ? openCount ? `${openCount} open` : "All closed" : "Nothing reported"}</p>
            </div>
            {canReport ? (
              <button type="button" disabled={Boolean(busy)} onClick={() => { setProblem(true); setReported(null); }} className={outline}>Report a problem</button>
            ) : <span className="text-[13px] text-slate-600">{closed ? "Booking closed" : "Reports are closed at this stage"}</span>}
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
      <section aria-label="Condition photos" className="rounded-xl border border-solid border-slate-200 bg-white p-4">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png" multiple className="hidden" onChange={(e) => void uploadPhotos(e.target.files)} />
        <div className="flex flex-wrap items-center gap-3">
          <div role="status" className="min-w-0 flex-1 basis-32">
            <h3 className="m-0 text-[15px] font-bold text-slate-950">Condition photos</h3>
            <p className="m-0 mt-0.5 text-[13px] text-slate-600">
              {photos.length ? <span className="inline-flex items-center gap-1.5"><Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />Saved as proof. Cannot be changed or removed.</span>
                : closed ? "None were added" : canPhoto ? "Proof of how the home looked. Check them first: they cannot be changed or removed." : "Open at move-in"}
            </p>
          </div>
          {canPhoto && <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className={outline}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Camera className="h-4 w-4" aria-hidden />} {uploading ? "Saving…" : photos.length ? "Add more" : "Add photos"}
          </button>}
        </div>
        {photoError ? <p role="alert" className="m-0 mt-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{photoError}</p> : null}
        {photoGroups.map((group, position) => (
          <div key={group.key} className={position ? "mt-4 border-0 border-t border-solid border-slate-300 pt-3" : "mt-3"}>
            <h4 className="m-0 flex items-baseline justify-between gap-3 text-[13px] font-semibold text-slate-900">{group.label}<span className="font-normal text-slate-600">{group.items.length}</span></h4>
            <ul aria-label={group.label} className="m-0 mt-2 grid list-none grid-cols-4 gap-1.5 p-0">
              {group.items.slice(0, allPhotos ? undefined : 4).map((photo, index) => (
                <li key={photo.src + index}>
                  <a href={photo.src} target="_blank" rel="noopener noreferrer" title={`Added ${day(photo.at)}`} className="block aspect-square overflow-hidden rounded-lg bg-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.src} alt={`${group.label}, photo ${index + 1}`} loading="lazy" className="size-full object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {photoGroups.some((group) => group.items.length > 4) && <button type="button" onClick={() => setAllPhotos((value) => !value)} className="mt-3 cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-[#02665e] hover:underline [font-family:inherit]">{allPhotos ? "Show fewer" : `Show all ${photos.length}`}</button>}
        {canPhoto && <p className="m-0 mt-2 text-xs text-slate-600">JPG or PNG, up to 12 at a time, 2 MB each.</p>}
      </section>

      {children}
      {error ? <p role="alert" className="m-0 text-[13px] text-red-700">{error}</p> : null}
      </div>
      </div>
    </div>
  );
}
