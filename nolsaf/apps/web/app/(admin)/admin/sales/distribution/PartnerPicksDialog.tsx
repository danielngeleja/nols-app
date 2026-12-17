"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2, Trash2, X } from "lucide-react";
import apiClient from "@/lib/apiClient";

type Pick = { ref: string; title: string; place: string | null; slug: string | null; addedAt: string | null; pinned: boolean; live: boolean };

const eatDate = (value: string | null) => (value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : "");

/** One partner's NoLSAF picks. An admin removes a single pick with a reason; the partner is told. */
export default function PartnerPicksDialog({ partner, onClose }: { partner: { name: string; agentCode: string }; onClose: () => void }) {
  const [picks, setPicks] = useState<Pick[] | null>(null);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<Pick | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try { const res = await apiClient.get<{ picks: Pick[] }>(`/api/admin/sales/distribution/${encodeURIComponent(partner.agentCode)}/picks`); setPicks(res.data.picks); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not load this partner's picks."); }
  }, [partner.agentCode]);
  useEffect(() => { void load(); }, [load]);

  const remove = async () => {
    if (!removing) return;
    setBusy(true); setError("");
    try {
      await apiClient.post(`/api/admin/sales/distribution/${encodeURIComponent(partner.agentCode)}/picks/${encodeURIComponent(removing.ref)}/remove`, { reason: reason.trim() });
      setRemoving(null); setReason("");
      await load();
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "That did not work. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  return <div className="fixed inset-0 z-[10001] grid place-items-center bg-neutral-950/45 p-4" role="dialog" aria-modal="true" aria-labelledby="picks-title">
    <div className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-lg border border-solid border-neutral-200 bg-white shadow-xl">
      <div className="flex items-start justify-between gap-3 border-0 border-b border-solid border-neutral-100 px-5 py-4">
        <div>
          <h2 id="picks-title" className="m-0 text-base font-bold text-neutral-900">{partner.name}&apos;s NoLSAF picks</h2>
          <p className="m-0 mt-0.5 text-xs text-neutral-500"><span className="font-mono">{partner.agentCode}</span>{picks ? ` · ${picks.length} added` : ""}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-md border-0 bg-transparent text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
        {error ? <p role="alert" className="m-0 mb-2 text-xs text-rose-700">{error}</p> : null}
        {!picks ? <div className="grid h-24 place-items-center text-[#02665e]"><Loader2 className="h-5 w-5 animate-spin" /></div>
          : picks.length ? <ul className="m-0 list-none divide-y divide-neutral-100 p-0">{picks.map((p) => <li key={p.ref} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="m-0 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-neutral-900">
                <span className="truncate">{p.title}</span>
                {p.live ? null : <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">Not shown</span>}
                {p.pinned ? <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">Pinned</span> : null}
              </p>
              <p className="m-0 text-[11px] text-neutral-500">{[p.place, p.addedAt ? `added ${eatDate(p.addedAt)}` : null].filter(Boolean).join(" · ")}</p>
            </div>
            {p.slug ? <a href={`/public/properties/${p.slug}`} target="_blank" rel="noopener noreferrer" aria-label={`Open ${p.title}`} className="grid h-7 w-7 place-items-center rounded-md border border-solid border-neutral-200 text-neutral-600 hover:bg-neutral-50"><ExternalLink className="h-3.5 w-3.5" /></a> : null}
            <button type="button" onClick={() => { setRemoving(p); setReason(""); }} className="inline-flex h-7 items-center gap-1 rounded-md border border-solid border-rose-200 bg-white px-2 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Remove</button>
          </li>)}</ul>
          : <p className="m-0 py-6 text-center text-xs text-neutral-500">This partner has not added any NoLSAF picks.</p>}
        {removing ? <div className="mt-3 rounded-md border border-solid border-rose-200 bg-rose-50/40 p-3">
          <label htmlFor="remove-reason" className="block text-xs font-bold text-neutral-800">Why remove &quot;{removing.title}&quot;?</label>
          <textarea id="remove-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder="The partner sees this reason." className="mt-1.5 box-border w-full rounded-md border border-solid border-neutral-200 px-3 py-2 text-xs outline-none focus:border-[#02665e]" />
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setRemoving(null)} className="h-8 rounded-md border border-solid border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700">Cancel</button>
            <button type="button" disabled={busy || reason.trim().length < 5} onClick={() => void remove()} className="inline-flex h-8 items-center gap-1.5 rounded-md border-0 bg-rose-600 px-3 text-xs font-bold text-white disabled:opacity-40">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}Remove pick</button>
          </div>
        </div> : null}
      </div>
      <p className="m-0 border-0 border-t border-solid border-neutral-100 px-5 py-2.5 text-[11px] leading-4 text-neutral-500">To keep a stay out of every partner&apos;s collection, block it under Collection referrals, Blocked stays.</p>
    </div>
  </div>;
}
