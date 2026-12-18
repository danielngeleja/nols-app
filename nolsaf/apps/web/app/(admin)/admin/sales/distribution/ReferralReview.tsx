"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Check, CheckCircle2, Loader2, Power, Settings2, Undo2, XCircle } from "lucide-react";
import apiClient from "@/lib/apiClient";

type Held = { key: string; kind?: "STAY" | "TOUR" | "LONG_STAY"; partner: string; agentCode: string | null; property: string | null; amount: number; currency: string; heldAt: string; reason: string | null; stay: { status: string; checkOut: string } | null };
type Data = {
  enabled: boolean; switchedOn: boolean; forcedOff: boolean; monthlyCap: number; changedAt: string | null; changeReason: string | null;
  month: { earned: number; netRevenue: number; bookings: number; refused: number }; held: Held[];
};
type Block = { ref: string; title: string; place: string | null; reason: string; blockedAt: string };
type TourBlock = { key: string; wholeOperator: boolean; title: string; operator: string; reason: string; blockedAt: string };
type Change = { kind: "switch"; enable: boolean } | { kind: "cap" };

const money = (value: number, currency = "TZS") => `${currency === "TZS" ? "TSh" : currency} ${Math.round(value).toLocaleString("en-US")}`;
const eatDate = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" });
const field = "box-border w-full rounded-md border border-solid border-neutral-200 px-3 py-2 text-xs outline-none [font-family:inherit] focus:border-[#02665e]";
const smallButton = "inline-flex h-7 items-center gap-1 rounded-md border border-solid bg-white px-2 text-[11px] font-semibold [font-family:inherit] disabled:opacity-40";

/**
 * Collection referrals, admin side: the on/off switch and monthly cap, this
 * month's totals, earnings held above the cap, and stays kept out of picks.
 */
export default function ReferralReview({ onSettingsChanged }: { onSettingsChanged?: () => void } = {}) {
  const [data, setData] = useState<Data | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [rejecting, setRejecting] = useState<Held | null>(null);
  const [reason, setReason] = useState("");
  const [change, setChange] = useState<Change | null>(null);
  const [changeReason, setChangeReason] = useState("");
  const [cap, setCap] = useState("");
  const [blockLink, setBlockLink] = useState("");
  const [blockReason, setBlockReason] = useState("");
  const [tourBlocks, setTourBlocks] = useState<TourBlock[]>([]);
  const [tourLink, setTourLink] = useState("");
  const [tourReason, setTourReason] = useState("");
  const [wholeOperator, setWholeOperator] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const [res, blockRes, tourRes] = await Promise.all([
        apiClient.get<Data>("/api/admin/sales/distribution/referrals"),
        apiClient.get<{ blocks: Block[] }>("/api/admin/sales/distribution/blocks"),
        apiClient.get<{ blocks: TourBlock[] }>("/api/admin/sales/distribution/tour-blocks").catch(() => ({ data: { blocks: [] as TourBlock[] } })),
      ]);
      setData(res.data);
      setBlocks(blockRes.data.blocks);
      setTourBlocks(tourRes.data.blocks);
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Could not load referral earnings.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key); setError("");
    try { await work(); await load(); return true; }
    catch (cause: any) { setError(cause?.response?.data?.error || "That did not work. Nothing was changed."); return false; }
    finally { setBusy(""); }
  };

  const act = (row: Held, kind: "release" | "reject") => run(row.key, async () => {
    await apiClient.post(`/api/admin/sales/distribution/referrals/${kind}`, kind === "release" ? { key: row.key } : { key: row.key, reason: reason.trim() });
    setRejecting(null); setReason("");
  });

  const saveChange = () => change && run("settings", async () => {
    const body = change.kind === "switch" ? { enabled: change.enable, reason: changeReason.trim() } : { monthlyCap: Number(cap), reason: changeReason.trim() };
    await apiClient.put("/api/admin/sales/distribution/referrals/settings", body);
    setChange(null); setChangeReason("");
    onSettingsChanged?.();
  });

  const block = () => run("block", async () => {
    await apiClient.post("/api/admin/sales/distribution/blocks", { property: blockLink.trim(), reason: blockReason.trim() });
    setBlockLink(""); setBlockReason("");
  });

  const blockTour = () => run("block-tour", async () => {
    await apiClient.post("/api/admin/sales/distribution/tour-blocks", { tour: tourLink.trim(), wholeOperator, reason: tourReason.trim() });
    setTourLink(""); setTourReason(""); setWholeOperator(false);
  });

  if (!data && !error) return null;
  const capValid = cap.trim() !== "" && Number.isFinite(Number(cap)) && Number(cap) >= 0;

  return <section className="rounded-lg border border-solid border-neutral-200 bg-white">
    <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5">
      <div>
        <h2 className="m-0 text-sm font-bold text-neutral-900">Collection referrals</h2>
        <p className="m-0 mt-0.5 text-xs text-neutral-500">Earnings on picks and tours booked from a partner&apos;s collection. This month, EAT.</p>
      </div>
      {data ? <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${data.enabled ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{data.enabled ? "Earning on" : "Earning off"}</span> : null}
    </div>
    {error ? <p role="alert" className="m-0 border-0 border-t border-solid border-neutral-100 px-4 py-2 text-xs text-rose-700">{error}</p> : null}

    {data ? <>
      <div className="grid gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-3 md:grid-cols-2">
        <div className="flex flex-col rounded-md border border-solid border-neutral-200 p-3">
          <p className="m-0 flex items-center gap-1.5 text-xs font-bold text-neutral-800"><Power className="h-3.5 w-3.5" />Referral earning</p>
          <p className="m-0 mt-1 text-[11px] leading-4 text-neutral-500">
            {data.forcedOff ? "Forced off on the server (SALES_DISTRIBUTION_REFERRALS_ENABLED=false)."
              : data.switchedOn ? "On for every line switched on in Service lines." : "Off. Picks and tours still show, nothing is earned."}
          </p>
          {data.changedAt ? <p className="m-0 mt-1 text-[11px] text-neutral-400">Changed {eatDate(data.changedAt)}{data.changeReason ? `: ${data.changeReason}` : ""}</p> : null}
          <div className="mt-auto pt-2">
            <button type="button" disabled={data.forcedOff} onClick={() => { setChange({ kind: "switch", enable: !data.switchedOn }); setChangeReason(""); }} className={`${smallButton} ${data.switchedOn ? "border-rose-200 text-rose-700 hover:bg-rose-50" : "border-emerald-200 text-emerald-800 hover:bg-emerald-50"}`}>
              <Power className="h-3.5 w-3.5" />{data.switchedOn ? "Switch off" : "Switch on"}
            </button>
          </div>
        </div>
        <div className="flex flex-col rounded-md border border-solid border-neutral-200 p-3">
          <p className="m-0 flex items-center gap-1.5 text-xs font-bold text-neutral-800"><Settings2 className="h-3.5 w-3.5" />Monthly cap per partner</p>
          <p className="m-0 mt-1 text-lg font-bold tabular-nums text-neutral-950">{money(data.monthlyCap)}</p>
          <p className="m-0 text-[11px] leading-4 text-neutral-500">Above this in one month waits for your review.</p>
          <div className="mt-auto pt-2">
            <button type="button" onClick={() => { setChange({ kind: "cap" }); setCap(String(Math.round(data.monthlyCap))); setChangeReason(""); }} className={`${smallButton} border-neutral-200 text-neutral-700 hover:bg-neutral-50`}><Settings2 className="h-3.5 w-3.5" />Change cap</button>
          </div>
        </div>
      </div>

      {change ? <div className="mx-4 mb-3 rounded-md border border-solid border-amber-200 bg-amber-50/50 p-3">
        <p className="m-0 text-xs font-bold text-neutral-800">{change.kind === "switch" ? (change.enable ? "Switch referral earning on" : "Switch referral earning off") : "Change the monthly cap"}</p>
        {change.kind === "switch" && !change.enable ? <p className="m-0 mt-1 text-[11px] text-neutral-600">Earnings already recorded stay. New work earns nothing while it is off.</p> : null}
        {change.kind === "cap" ? <label className="mt-2 block text-[11px] font-bold text-neutral-700">Cap in TSh<input type="number" min="0" step="1000" value={cap} onChange={(e) => setCap(e.target.value)} className={`${field} mt-1 max-w-[200px]`} /></label> : null}
        <label className="mt-2 block text-[11px] font-bold text-neutral-700">Reason<input value={changeReason} maxLength={300} onChange={(e) => setChangeReason(e.target.value)} placeholder="Recorded in the audit log" className={`${field} mt-1`} /></label>
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" onClick={() => setChange(null)} className={`${smallButton} h-8 border-neutral-200 px-3 text-neutral-700`}>Cancel</button>
          <button type="button" disabled={busy === "settings" || changeReason.trim().length < 5 || (change.kind === "cap" && !capValid)} onClick={() => void saveChange()} className="inline-flex h-8 items-center gap-1.5 rounded-md border-0 bg-[#02665e] px-3 text-xs font-bold text-white [font-family:inherit] disabled:opacity-40">{busy === "settings" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}Save</button>
        </div>
      </div> : null}

      <div className="grid grid-cols-2 gap-px border-0 border-t border-solid border-neutral-100 bg-neutral-100 md:grid-cols-4">
        {[
          { label: "Earned by partners", value: money(data.month.earned), tone: "text-neutral-950" },
          { label: "NoLSAF net revenue on them", value: money(data.month.netRevenue), tone: "text-neutral-950" },
          { label: "Bookings earning", value: data.month.bookings.toLocaleString("en-US"), tone: "text-neutral-950" },
          { label: "Refused", value: data.month.refused.toLocaleString("en-US"), tone: data.month.refused ? "text-rose-700" : "text-neutral-950" },
        ].map((item) => <div key={item.label} className="bg-white px-4 py-2.5"><p className="m-0 text-[11px] text-neutral-500">{item.label}</p><p className={`m-0 mt-0.5 text-base font-bold tabular-nums ${item.tone}`}>{item.value}</p></div>)}
      </div>

      <div className="border-0 border-t border-solid border-neutral-100 px-4 py-3">
        <h3 className="m-0 flex items-center gap-2 text-xs font-bold text-neutral-800">Held above the monthly cap{data.held.length ? <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">{data.held.length}</span> : null}</h3>
        {data.held.length ? <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[720px] border-collapse text-xs">
          <thead><tr className="text-left text-[11px] text-neutral-500"><th className="py-1.5 pr-3 font-semibold">Partner</th><th className="py-1.5 pr-3 font-semibold">Stay</th><th className="py-1.5 pr-3 font-semibold">Guest status</th><th className="py-1.5 pr-3 text-right font-semibold">Amount</th><th className="py-1.5 pr-3 font-semibold">Held since</th><th className="py-1.5 font-semibold" /></tr></thead>
          <tbody>{data.held.map((row) => <tr key={row.key} className="border-0 border-t border-solid border-neutral-100">
            <td className="py-2 pr-3"><span className="font-semibold text-neutral-900">{row.partner}</span>{row.agentCode ? <span className="block text-[10px] text-neutral-500">{row.agentCode}</span> : null}</td>
            <td className="py-2 pr-3 text-neutral-700">{row.property || (row.kind === "TOUR" ? "Tour" : row.kind === "LONG_STAY" ? "Long stay" : "Stay")}{row.kind && row.kind !== "STAY" ? <span className="ml-1.5 rounded-[3px] bg-neutral-100 px-1 py-0.5 text-[10px] font-semibold text-neutral-600">{row.kind === "TOUR" ? "Tour" : "Long stay"}</span> : null}</td>
            <td className="py-2 pr-3 text-neutral-600">{row.stay ? `${row.stay.status.replace(/_/g, " ").toLowerCase()}, out ${eatDate(row.stay.checkOut)}` : "Unknown"}</td>
            <td className="py-2 pr-3 text-right font-bold tabular-nums text-neutral-900">{money(row.amount, row.currency)}</td>
            <td className="py-2 pr-3 text-neutral-600">{eatDate(row.heldAt)}</td>
            <td className="py-2 text-right"><div className="inline-flex gap-1.5">
              <button type="button" disabled={!!busy} onClick={() => void act(row, "release")} className={`${smallButton} border-emerald-200 text-emerald-800 hover:bg-emerald-50`}>{busy === row.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}Release</button>
              <button type="button" disabled={!!busy} onClick={() => { setRejecting(row); setReason(""); }} className={`${smallButton} border-rose-200 text-rose-700 hover:bg-rose-50`}><XCircle className="h-3.5 w-3.5" />Reject</button>
            </div></td>
          </tr>)}</tbody>
        </table></div> : <p className="m-0 mt-1.5 inline-flex items-center gap-1 text-xs text-emerald-800"><Check className="h-3.5 w-3.5" />Nothing is waiting for review.</p>}
        <p className="m-0 mt-2 text-[11px] leading-4 text-neutral-500">Released earnings still wait for checkout before the partner can withdraw them. The partner is told either way.</p>
      </div>
    </> : null}

    <div className="border-0 border-t border-solid border-neutral-100 px-4 py-3">
      <h3 className="m-0 flex items-center gap-1.5 text-xs font-bold text-neutral-800"><Ban className="h-3.5 w-3.5" />Blocked stays</h3>
      <p className="m-0 mt-0.5 text-[11px] leading-4 text-neutral-500">A blocked stay leaves every partner&apos;s picks at once and cannot be added again. Bookings already made keep their referral.</p>
      <div className="mt-2 grid gap-2 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
        <input value={blockLink} onChange={(e) => setBlockLink(e.target.value)} placeholder="Paste the stay's link" className={field} aria-label="Stay link" />
        <input value={blockReason} maxLength={300} onChange={(e) => setBlockReason(e.target.value)} placeholder="Reason, for example owner asked" className={field} aria-label="Reason" />
        <button type="button" disabled={busy === "block" || blockLink.trim().length < 5 || blockReason.trim().length < 5} onClick={() => void block()} className="inline-flex h-[34px] items-center justify-center gap-1.5 rounded-md border-0 bg-rose-600 px-3 text-xs font-bold text-white [font-family:inherit] disabled:opacity-40">{busy === "block" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}Block</button>
      </div>
      {blocks.length ? <ul className="m-0 mt-2 list-none divide-y divide-neutral-100 p-0">{blocks.map((b) => <li key={b.ref} className="flex items-center gap-3 py-2 text-xs">
        <div className="min-w-0 flex-1"><p className="m-0 truncate font-semibold text-neutral-900">{b.title}</p><p className="m-0 truncate text-[11px] text-neutral-500">{[b.place, b.reason, `blocked ${eatDate(b.blockedAt)}`].filter(Boolean).join(" · ")}</p></div>
        <button type="button" disabled={!!busy} onClick={() => void run(b.ref, () => apiClient.post(`/api/admin/sales/distribution/blocks/${encodeURIComponent(b.ref)}/unblock`, {}))} className={`${smallButton} border-neutral-200 text-neutral-700 hover:bg-neutral-50`}>{busy === b.ref ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}Unblock</button>
      </li>)}</ul> : <p className="m-0 mt-2 text-xs text-neutral-500">No stays are blocked.</p>}
    </div>

    <div className="border-0 border-t border-solid border-neutral-100 px-4 py-3">
      <h3 className="m-0 flex items-center gap-1.5 text-xs font-bold text-neutral-800"><Ban className="h-3.5 w-3.5" />Blocked tours</h3>
      <p className="m-0 mt-0.5 text-[11px] leading-4 text-neutral-500">A blocked tour, or every tour by a blocked operator, leaves every partner&apos;s collection at once and cannot be added again. Tours already booked keep their referral.</p>
      <div className="mt-2 grid gap-2 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto_auto]">
        <input value={tourLink} onChange={(e) => setTourLink(e.target.value)} placeholder="Paste the tour's booking link" className={field} aria-label="Tour link" />
        <input value={tourReason} maxLength={300} onChange={(e) => setTourReason(e.target.value)} placeholder="Reason, for example operator complaints" className={field} aria-label="Reason" />
        <label className="inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold text-neutral-700"><input type="checkbox" checked={wholeOperator} onChange={(e) => setWholeOperator(e.target.checked)} />Whole operator</label>
        <button type="button" disabled={busy === "block-tour" || tourLink.trim().length < 5 || tourReason.trim().length < 5} onClick={() => void blockTour()} className="inline-flex h-[34px] items-center justify-center gap-1.5 rounded-md border-0 bg-rose-600 px-3 text-xs font-bold text-white [font-family:inherit] disabled:opacity-40">{busy === "block-tour" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}Block</button>
      </div>
      {tourBlocks.length ? <ul className="m-0 mt-2 list-none divide-y divide-neutral-100 p-0">{tourBlocks.map((b) => <li key={b.key} className="flex items-center gap-3 py-2 text-xs">
        <div className="min-w-0 flex-1"><p className="m-0 flex items-center gap-1.5 truncate font-semibold text-neutral-900">{b.title}{b.wholeOperator ? <span className="rounded-[3px] bg-neutral-100 px-1 py-0.5 text-[10px] font-semibold text-neutral-600">Whole operator</span> : null}</p><p className="m-0 truncate text-[11px] text-neutral-500">{[b.wholeOperator ? null : b.operator, b.reason, `blocked ${eatDate(b.blockedAt)}`].filter(Boolean).join(" · ")}</p></div>
        <button type="button" disabled={!!busy} onClick={() => void run(b.key, () => apiClient.post("/api/admin/sales/distribution/tour-blocks/unblock", { key: b.key }))} className={`${smallButton} border-neutral-200 text-neutral-700 hover:bg-neutral-50`}>{busy === b.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}Unblock</button>
      </li>)}</ul> : <p className="m-0 mt-2 text-xs text-neutral-500">No tours are blocked.</p>}
    </div>

    {rejecting ? <div className="fixed inset-0 z-[10001] grid place-items-center bg-neutral-950/45 p-4" role="dialog" aria-modal="true" aria-labelledby="reject-title">
      <div className="w-full max-w-md rounded-lg border border-solid border-neutral-200 bg-white p-5 shadow-xl">
        <h2 id="reject-title" className="m-0 text-base font-bold text-neutral-900">Reject {money(rejecting.amount, rejecting.currency)} for {rejecting.partner}</h2>
        <p className="m-0 mt-2 text-xs leading-5 text-neutral-600">The earning is reversed and the partner is told, with your reason.</p>
        <label htmlFor="reject-reason" className="mt-4 block text-xs font-bold text-neutral-800">Reason</label>
        <textarea id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} className={`${field} mt-1.5`} />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setRejecting(null)} className="h-9 rounded-md border border-solid border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700">Cancel</button>
          <button type="button" disabled={!!busy || reason.trim().length < 5} onClick={() => void act(rejecting, "reject")} className="inline-flex h-9 items-center gap-1.5 rounded-md border-0 bg-rose-600 px-3 text-xs font-bold text-white disabled:opacity-40">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}Reject earning</button>
        </div>
      </div>
    </div> : null}
  </section>;
}
