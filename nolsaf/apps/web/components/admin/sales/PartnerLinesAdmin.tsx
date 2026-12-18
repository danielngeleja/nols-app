"use client";

/**
 * Admin: what a partner sells (docs/SALES_DISTRIBUTION.md, Lines of business),
 * inside the partner record. Stays, long stays and tours; at least one. A
 * change needs a reason, is audited, and the partner is told. Taking a line
 * away stops new work in it at once; what they signed keeps earning.
 */
import { useCallback, useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import apiClient from "@/lib/apiClient";

type Line = "STAYS" | "LONG_STAY" | "TOURS";
type Performance = { offered: number; booked: number; earnedTzs: number };
type State = { current: Line[]; all: Array<{ line: Line; label: string }>; performance?: Record<Line, Performance>; performanceDays?: number };

const HINT: Record<Line, string> = {
  STAYS: "Nightly properties and NoLSAF picks.",
  LONG_STAY: "Landlords, monthly homes and long-stay picks.",
  TOURS: "Operator packages, including Agency Desk links.",
};
const OFFERED: Record<Line, string> = { STAYS: "stays", LONG_STAY: "homes", TOURS: "tours" };
const short = (value: number) => (value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : value >= 10_000 ? `${Math.round(value / 1000)}k` : Math.round(value).toLocaleString("en-US"));

/** Active: earning or booked lately. Quiet: on offer, nothing came of it. Idle: nothing on offer. */
function pulse(p: Performance | undefined): { label: string; dot: string } {
  if (!p) return { label: "", dot: "" };
  if (p.earnedTzs > 0 || p.booked > 0) return { label: "Active", dot: "bg-emerald-500" };
  if (p.offered > 0) return { label: "Quiet", dot: "bg-amber-400" };
  return { label: "Idle", dot: "bg-neutral-300" };
}

const card = "overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white";
const head = "m-0 border-0 border-b border-solid border-neutral-100 bg-neutral-50 px-4 py-2 text-[12px] font-semibold text-neutral-700";
const field = "h-10 w-full min-w-0 rounded-md border border-solid border-neutral-200 bg-white px-3 text-sm text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-emerald-400";
const primary = "inline-flex h-10 items-center gap-1.5 rounded-md border-0 bg-emerald-700 px-3.5 text-[13px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50";

export default function PartnerLinesAdmin({ partnerId }: { partnerId: number }) {
  const [state, setState] = useState<State | null>(null);
  const [picked, setPicked] = useState<Line[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const { data } = await apiClient.get<State>(`/api/admin/sales/partners/${partnerId}/lines`);
      setState(data);
      setPicked(data.current);
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Could not load what this partner sells");
    }
  }, [partnerId]);
  useEffect(() => { void load(); }, [load]);

  const changed = Boolean(state) && [...picked].sort().join() !== [...(state?.current ?? [])].sort().join();
  const toggle = (line: Line) => { setNotice(""); setPicked((now) => (now.includes(line) ? now.filter((l) => l !== line) : [...now, line])); };

  const save = async () => {
    if (!picked.length) { setError("A partner sells at least one line."); return; }
    if (reason.trim().length < 5) { setError("Write a reason of at least 5 characters first."); return; }
    setBusy(true); setError("");
    try {
      await apiClient.put(`/api/admin/sales/partners/${partnerId}/lines`, { lines: picked, reason: reason.trim() });
      setReason("");
      setNotice("Saved. The partner has been told.");
      await load();
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Could not save");
    } finally {
      setBusy(false);
    }
  };

  if (!state) return <div className={`${card} grid h-32 place-items-center text-emerald-700`}>{error ? <p className="m-0 text-sm text-rose-700">{error}</p> : <Loader2 className="h-5 w-5 animate-spin" />}</div>;
  return (
    <section className={card}>
      <p className={`${head} flex items-center justify-between`}>What this partner sells{state.performance ? <span className="text-[11px] font-medium text-neutral-400">last {state.performanceDays ?? 30} days</span> : null}</p>
      <div className="grid gap-2 p-4 sm:grid-cols-3">
        {state.all.map(({ line, label }) => {
          const on = picked.includes(line);
          const p = state.performance?.[line];
          const status = pulse(p);
          return (
            <button key={line} type="button" onClick={() => toggle(line)} aria-pressed={on}
              className={`flex min-w-0 flex-col rounded-md border border-solid px-3 py-2.5 text-left [font-family:inherit] transition ${on ? "border-emerald-600 bg-emerald-50/60" : "border-neutral-200 bg-white hover:border-neutral-300"}`}>
              <span className="flex items-start gap-2.5">
                <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-[3px] border border-solid ${on ? "border-emerald-700 bg-emerald-700 text-white" : "border-neutral-300 bg-white"}`}>{on ? <Check className="h-3 w-3" /> : null}</span>
                <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2 text-[13px] font-semibold text-neutral-900">{label}{p && (on || p.offered || p.earnedTzs) ? <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-neutral-500"><span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />{status.label}</span> : null}</span><span className="mt-0.5 block text-[11.5px] leading-4 text-neutral-500">{HINT[line]}</span></span>
              </span>
              {p ? <span className={`mt-2.5 grid grid-cols-3 gap-1 border-0 border-t border-solid pt-2 ${on ? "border-emerald-100" : "border-neutral-100"}`}>
                {([[short(p.offered), OFFERED[line]], [short(p.booked), "booked"], [`TSh ${short(p.earnedTzs)}`, "earned"]] as const).map(([value, caption]) => <span key={caption} className="min-w-0">
                  <span className={`block truncate text-[13px] font-bold tabular-nums ${value === "0" || value === "TSh 0" ? "text-neutral-300" : "text-neutral-900"}`}>{value}</span>
                  <span className="block text-[10px] text-neutral-500">{caption}</span>
                </span>)}
              </span> : null}
            </button>
          );
        })}
      </div>
      <div className="border-0 border-t border-solid border-neutral-100 px-4 py-3">
        <p className="m-0 text-[12px] leading-5 text-neutral-500">Removing a line stops new work in it at once. What is already signed keeps earning.</p>
        {changed ? (
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason, kept in the audit log" className={field} />
            <button type="button" onClick={() => void save()} disabled={busy} className={`${primary} shrink-0 justify-center`}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Save lines</button>
          </div>
        ) : null}
        {error ? <p role="alert" className="m-0 mt-2 text-xs text-rose-700">{error}</p> : null}
        {notice ? <p className="m-0 mt-2 text-xs text-emerald-800">{notice}</p> : null}
      </div>
    </section>
  );
}
