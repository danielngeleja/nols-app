"use client";

/**
 * What every Distribution page shares (docs/SALES_DISTRIBUTION.md): the report
 * on every partner's public collection link and the chosen period. Read once
 * here, so moving between the pages does not load again. Figures are anonymous.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import apiClient from "@/lib/apiClient";
import Figures from "./Figures";
import type { Report } from "./model";
import { DISTRIBUTION_SECTIONS } from "./sections";
import css from "./distribution.module.css";

type Workspace = {
  report: Report;
  /** Earnings above the monthly cap that wait for review. Null while it is read, or when it could not be. */
  held: number | null;
  reload: () => Promise<void>;
};
const Shared = createContext<Workspace | null>(null);
export function useDistribution() {
  const shared = useContext(Shared);
  if (!shared) throw new Error("useDistribution is for the Distribution pages");
  return shared;
}

export default function DistributionWorkspace({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const section = DISTRIBUTION_SECTIONS.find((s) => s.href === pathname) ?? DISTRIBUTION_SECTIONS[0];
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [report, setReport] = useState<Report | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const latest = useRef(0);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    setLoading(true); setError("");
    apiClient.get<{ held: unknown[] }>("/api/admin/sales/distribution/referrals").then((r) => { if (mine === latest.current) setHeld(r.data.held.length); }).catch(() => { if (mine === latest.current) setHeld(null); });
    try { const { data } = await apiClient.get<Report>("/api/admin/sales/distribution", { params: { days } }); if (mine === latest.current) setReport(data); }
    catch (cause: any) { if (mine === latest.current) setError(cause?.response?.data?.error || "Could not load distribution."); }
    finally { if (mine === latest.current) setLoading(false); }
  }, [days]);
  useEffect(() => { void load(); }, [load]);

  const shared = useMemo<Workspace | null>(() => (report ? { report, held, reload: load } : null), [report, held, load]);

  return (
    <div className="w-full min-w-0 space-y-4">
      {/* The path above names the page for the eye; this names it for a screen reader. */}
      <h1 className="sr-only">{section.title}</h1>
      {section.period ? <div className={css.top}>
        {report ? <Figures report={report} waiting={loading} /> : <span />}
        <div className={css.tools}>
          <div role="group" aria-label="Reporting period">{([7, 30, 90] as const).map((value) => <button key={value} type="button" onClick={() => setDays(value)} aria-pressed={days === value}>{value} days</button>)}</div>
          <button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh" title="Refresh"><RefreshCw className={loading ? "animate-spin" : ""} /></button>
        </div>
      </div> : null}

      {error && section.period ? <p role="alert" className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}{report ? " These are the last figures that loaded." : ""} <button type="button" onClick={() => void load()} className="cursor-pointer border-0 bg-transparent p-0 text-sm font-semibold text-rose-900 underline [font-family:inherit]">Try again</button></p> : null}
      {!section.period ? children : shared ? <Shared.Provider value={shared}>{children}</Shared.Provider> : loading ? <p className="m-0 flex items-center gap-2 p-5 text-sm text-neutral-600"><Loader2 className="h-4 w-4 animate-spin" />Loading</p> : null}
    </div>
  );
}
