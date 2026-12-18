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
type State = { current: Line[]; all: Array<{ line: Line; label: string }> };

const HINT: Record<Line, string> = {
  STAYS: "Sign nightly properties, share them and NoLSAF picks.",
  LONG_STAY: "Sign landlords, share monthly homes and long-stay picks.",
  TOURS: "Sell packages from operators NoLSAF signed. Includes Agency Desk tour links.",
};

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
      <p className={head}>What this partner sells</p>
      <div className="grid gap-2 p-4 sm:grid-cols-3">
        {state.all.map(({ line, label }) => {
          const on = picked.includes(line);
          return (
            <button key={line} type="button" onClick={() => toggle(line)} aria-pressed={on}
              className={`flex min-w-0 items-start gap-2.5 rounded-md border border-solid px-3 py-2.5 text-left [font-family:inherit] transition ${on ? "border-emerald-600 bg-emerald-50/60" : "border-neutral-200 bg-white hover:border-neutral-300"}`}>
              <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-[3px] border border-solid ${on ? "border-emerald-700 bg-emerald-700 text-white" : "border-neutral-300 bg-white"}`}>{on ? <Check className="h-3 w-3" /> : null}</span>
              <span className="min-w-0"><span className="block text-[13px] font-semibold text-neutral-900">{label}</span><span className="mt-0.5 block text-[11.5px] leading-4 text-neutral-500">{HINT[line]}</span></span>
            </button>
          );
        })}
      </div>
      <div className="border-0 border-t border-solid border-neutral-100 px-4 py-3">
        <p className="m-0 text-[12px] leading-5 text-neutral-600">Taking a line away hides it from the partner&apos;s collection and stops new work in it at once. What they already signed keeps earning under its own rules.</p>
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
