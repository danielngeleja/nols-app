"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import api from "@/lib/apiClient";
import { parseDeletionReview, type DeletionReview } from "@/lib/accountDeletion";

export default function AccountClosure({ onCancel, onWorking }: { onCancel: () => void; onWorking?: (busy: boolean) => void }) {
  const [review, setReview] = useState<DeletionReview | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const revision = useRef(0), operation = useRef(false);
  const load = useCallback(async () => {
    if (operation.current) return;
    const current = ++revision.current; setLoading(true); setError(""); setReview(null); setConfirmed(false);
    try {
      const response = await api.get("/api/account/deletion-review");
      if (response.data?.ok !== true) throw new Error("Could not confirm the account review.");
      const next = parseDeletionReview(response.data.review); if (current === revision.current) setReview(next);
    } catch (failure: any) { if (current === revision.current) setError(failure?.response?.data?.error || failure.message || "Could not check outstanding responsibilities."); }
    finally { if (current === revision.current) setLoading(false); }
  }, []);
  useEffect(() => {
    void load(); window.addEventListener("focus", load);
    return () => { ++revision.current; window.removeEventListener("focus", load); };
  }, [load]);
  useEffect(() => { onWorking?.(busy); return () => onWorking?.(false); }, [busy, onWorking]);
  const eligible = Boolean(review?.eligible && !loading);
  const matches = Boolean(review?.confirmationName && name.trim().toLocaleLowerCase() === review.confirmationName.toLocaleLowerCase());
  async function close() {
    if (!eligible || !matches || !confirmed || operation.current) return;
    operation.current = true; ++revision.current; setBusy(true); setError("");
    try {
      const response = await api.delete("/api/account", { data: { confirmationName: name.trim() } });
      if (response.data?.ok !== true) throw new Error("Closure was not confirmed. Refresh the review before retrying.");
      try { await fetch("/api/auth/logout", { method: "POST", credentials: "include" }); } catch { /* The API has already revoked the sessions. */ }
      window.location.assign("/");
    } catch (failure: any) {
      setReview(null); setName(""); setConfirmed(false);
      if (failure?.response?.data?.review) { try { setReview(parseDeletionReview(failure.response.data.review)); } catch { /* Keep closure disabled. */ } }
      setError(failure?.response?.data?.error || failure.message || "Could not close your account. Refresh before retrying.");
      setBusy(false);
    } finally { operation.current = false; }
  }
  return <section className="space-y-4 p-5">
    <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-lg bg-slate-100 text-[#02665e]"><ShieldCheck size={20} /></span><div><h2 className="m-0 text-lg font-bold text-slate-900">Close your account</h2><p className="m-0 text-xs text-slate-500">Review your outstanding responsibilities</p></div></div>
    <p className="m-0 text-sm leading-6 text-slate-600">Bookings, leases, assigned work and payments must be completed or formally resolved first. Closing your account does not cancel them.</p>
    {loading ? <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><Loader2 size={16} className="animate-spin" />Checking bookings, work and payments...</p> : null}
    {review ? <div className="divide-y divide-slate-200 rounded-lg border border-solid border-slate-200 bg-white">
      <div className="flex items-center gap-2 p-3 text-sm font-bold text-slate-800">{review.eligible ? <CheckCircle2 size={17} className="text-[#02665e]" /> : <AlertCircle size={17} className="text-amber-700" />}{review.eligible ? "Ready for closure" : "Complete these before closing"}</div>
      {review.blockers.map(blocker => <div key={blocker.code} className="space-y-1.5 p-3"><div className="flex items-center justify-between gap-3"><span className="text-sm font-semibold text-slate-900">{blocker.title}</span><span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-bold tabular-nums text-amber-800">{blocker.count}</span></div><p className="m-0 text-xs leading-5 text-slate-500">{blocker.action}</p><Link href={blocker.href} className="text-xs font-bold text-[#02665e] no-underline">Review and resolve</Link></div>)}
      {review.eligible ? <p className="m-0 p-3 text-xs leading-5 text-slate-500">No outstanding responsibilities were found. These checks run again when you confirm.</p> : null}
    </div> : null}
    {error ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p> : null}
    {eligible ? <div className="space-y-3">
      <p className="m-0 text-xs leading-5 text-slate-500">Listings will be withdrawn and access will end. Required booking, payment and audit records are retained. Closure cannot be undone.</p>
      <label className="block space-y-2 text-xs font-semibold text-slate-600"><span>Type your saved account name: {review?.confirmationName}</span><input value={name} onChange={event => setName(event.target.value)} disabled={busy} autoComplete="off" className="box-border h-11 w-full rounded-lg border border-solid border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-[#02665e]" /></label>
      <label className="flex items-start gap-2 text-xs leading-5 text-slate-600"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy} className="mt-1" />I understand that this permanently closes my access.</label>
      <button type="button" disabled={!matches || !confirmed || busy} onClick={() => void close()} className="h-11 w-full rounded-lg border-0 bg-rose-600 text-sm font-bold text-white disabled:opacity-40">{busy ? "Closing account..." : "Permanently close account"}</button>
    </div> : null}
    <div className="flex gap-2"><button type="button" onClick={onCancel} disabled={busy} className="h-10 flex-1 rounded-lg border border-solid border-slate-200 bg-white text-xs font-bold text-slate-600 disabled:opacity-40">Keep my account</button><button type="button" disabled={loading || busy} onClick={() => void load()} className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border-0 bg-[#eaf4f2] text-xs font-bold text-[#02665e] disabled:opacity-40"><RefreshCw size={14} />Refresh review</button></div>
  </section>;
}
