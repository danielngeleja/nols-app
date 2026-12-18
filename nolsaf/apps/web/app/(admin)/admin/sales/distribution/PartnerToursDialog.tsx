"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, ExternalLink, Loader2, Trash2, X } from "lucide-react";
import apiClient from "@/lib/apiClient";

type Tour = { key: string | null; operatorKey: string | null; title: string; operator: string; addedAt: string | null; live: boolean; blocked: "TOUR" | "OPERATOR" | null; href: string | null };
type Action = { kind: "remove" | "block-tour" | "block-operator"; tour: Tour };

const eatDate = (value: string | null) => (value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }) : "");
const ACTION: Record<Action["kind"], { question: (t: Tour) => string; button: string; note: string }> = {
  remove: { question: (t) => `Why remove "${t.title}" from this collection?`, button: "Remove tour", note: "Only this partner's collection. The partner sees your reason." },
  "block-tour": { question: (t) => `Why block "${t.title}" from every collection?`, button: "Block tour", note: "It leaves every partner's collection now and cannot be added again. Tours already booked keep their referral." },
  "block-operator": { question: (t) => `Why block every tour by ${t.operator}?`, button: "Block operator", note: "All of this operator's tours leave every collection now and cannot be added again. Tours already booked keep their referral." },
};

/** One partner's tours. An admin removes one, or blocks a tour or its operator everywhere, with a reason. */
export default function PartnerToursDialog({ partner, onClose }: { partner: { name: string; agentCode: string }; onClose: () => void }) {
  const [tours, setTours] = useState<Tour[] | null>(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try { const res = await apiClient.get<{ tours: Tour[] }>(`/api/admin/sales/distribution/${encodeURIComponent(partner.agentCode)}/tours`); setTours(res.data.tours); }
    catch (cause: any) { setError(cause?.response?.data?.error || "Could not load this partner's tours."); }
  }, [partner.agentCode]);
  useEffect(() => { void load(); }, [load]);

  const confirm = async () => {
    if (!action) return;
    setBusy(true); setError("");
    try {
      if (action.kind === "remove") {
        await apiClient.post(`/api/admin/sales/distribution/${encodeURIComponent(partner.agentCode)}/tours/remove`, { key: action.tour.key, reason: reason.trim() });
      } else {
        const tour = action.kind === "block-operator" ? action.tour.operatorKey : action.tour.key;
        await apiClient.post("/api/admin/sales/distribution/tour-blocks", { tour, wholeOperator: action.kind === "block-operator", reason: reason.trim() });
      }
      setAction(null); setReason("");
      await load();
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "That did not work. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  const small = "inline-flex h-7 items-center gap-1 rounded-md border border-solid bg-white px-2 text-[11px] font-semibold [font-family:inherit]";
  return <div className="fixed inset-0 z-[10001] grid place-items-center bg-neutral-950/45 p-4" role="dialog" aria-modal="true" aria-labelledby="tours-title">
    <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border border-solid border-neutral-200 bg-white shadow-xl">
      <div className="flex items-start justify-between gap-3 border-0 border-b border-solid border-neutral-100 px-5 py-4">
        <div>
          <h2 id="tours-title" className="m-0 text-base font-bold text-neutral-900">{partner.name}&apos;s tours</h2>
          <p className="m-0 mt-0.5 text-xs text-neutral-500"><span className="font-mono">{partner.agentCode}</span>{tours ? ` · ${tours.length} added` : ""}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-7 w-7 place-items-center rounded-md border-0 bg-transparent text-neutral-500 hover:bg-neutral-100"><X className="h-4 w-4" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
        {error ? <p role="alert" className="m-0 mb-2 text-xs text-rose-700">{error}</p> : null}
        {!tours ? <div className="grid h-24 place-items-center text-[#02665e]"><Loader2 className="h-5 w-5 animate-spin" /></div>
          : tours.length ? <ul className="m-0 list-none divide-y divide-neutral-100 p-0">{tours.map((t, i) => <li key={t.key || i} className="flex flex-wrap items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="m-0 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-neutral-900">
                <span className="truncate">{t.title}</span>
                {t.blocked ? <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">{t.blocked === "OPERATOR" ? "Operator blocked" : "Blocked"}</span>
                  : t.live ? null : <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">Not shown</span>}
              </p>
              <p className="m-0 text-[11px] text-neutral-500">{[t.operator, t.addedAt ? `added ${eatDate(t.addedAt)}` : null].filter(Boolean).join(" · ")}</p>
            </div>
            <div className="inline-flex flex-wrap gap-1.5">
              {t.href ? <a href={t.href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${t.title}`} className="grid h-7 w-7 place-items-center rounded-md border border-solid border-neutral-200 text-neutral-600 hover:bg-neutral-50"><ExternalLink className="h-3.5 w-3.5" /></a> : null}
              {t.key ? <button type="button" onClick={() => { setAction({ kind: "remove", tour: t }); setReason(""); }} className={`${small} border-rose-200 text-rose-700 hover:bg-rose-50`}><Trash2 className="h-3.5 w-3.5" />Remove</button> : null}
              {t.key && !t.blocked ? <button type="button" onClick={() => { setAction({ kind: "block-tour", tour: t }); setReason(""); }} className={`${small} border-neutral-200 text-neutral-700 hover:bg-neutral-50`}><Ban className="h-3.5 w-3.5" />Block tour</button> : null}
              {t.operatorKey && t.blocked !== "OPERATOR" ? <button type="button" onClick={() => { setAction({ kind: "block-operator", tour: t }); setReason(""); }} className={`${small} border-neutral-200 text-neutral-700 hover:bg-neutral-50`}><Ban className="h-3.5 w-3.5" />Block operator</button> : null}
            </div>
          </li>)}</ul>
          : <p className="m-0 py-6 text-center text-xs text-neutral-500">This partner has not added any tours.</p>}
        {action ? <div className="mt-3 rounded-md border border-solid border-rose-200 bg-rose-50/40 p-3">
          <label htmlFor="tour-action-reason" className="block text-xs font-bold text-neutral-800">{ACTION[action.kind].question(action.tour)}</label>
          <p className="m-0 mt-0.5 text-[11px] text-neutral-600">{ACTION[action.kind].note}</p>
          <textarea id="tour-action-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder="Recorded in the audit log" className="mt-1.5 box-border w-full rounded-md border border-solid border-neutral-200 px-3 py-2 text-xs outline-none [font-family:inherit] focus:border-[#02665e]" />
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setAction(null)} className="h-8 rounded-md border border-solid border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 [font-family:inherit]">Cancel</button>
            <button type="button" disabled={busy || reason.trim().length < 5} onClick={() => void confirm()} className="inline-flex h-8 items-center gap-1.5 rounded-md border-0 bg-rose-600 px-3 text-xs font-bold text-white [font-family:inherit] disabled:opacity-40">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : action.kind === "remove" ? <Trash2 className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}{ACTION[action.kind].button}</button>
          </div>
        </div> : null}
      </div>
      <p className="m-0 border-0 border-t border-solid border-neutral-100 px-5 py-2.5 text-[11px] leading-4 text-neutral-500">Blocked tours and operators are listed under Collection referrals, Blocked tours, where you can lift a block.</p>
    </div>
  </div>;
}
