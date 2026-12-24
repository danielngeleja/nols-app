"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, RefreshCw, Search, Unplug } from "lucide-react";
import apiClient from "@/lib/apiClient";
import CenterModal from "@/components/security-centre/CenterModal";
import { ProblemLine } from "@/components/ui/PageProblem";
import { count, speed } from "./model";
import css from "./platform.module.css";

type Request = { requestId: string; method: string; path: string; statusCode: number; durationMs: number; timestamp: string };
type Route = { route: string; count: number; slowCount: number; errors: number; p95DurationMs: number };
type Snapshot = { summary: { topRoutes: Route[]; requestsInWindow: number; p95DurationMs: number; uptimeSeconds: number }; recent: Request[]; slow: Request[]; errors: Request[] };
const VIEWS = { recent: "Latest", errors: "Errors", slow: "Slow", busy: "Busiest" } as const;
type View = keyof typeof VIEWS;

const uptime = (seconds: number) => {
  const days = Math.floor(seconds / 86400), hours = Math.floor((seconds % 86400) / 3600), minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`;
};
const second = (value: string) => new Date(value).toLocaleTimeString("en-GB", { timeZone: "Africa/Dar_es_Salaam", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** The raw requests of this one server, for whoever fixes a problem. Closed until asked for. */
export default function RequestLog({ beat }: { beat: number }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>("recent");
  const [find, setFind] = useState("");
  const [clearing, setClearing] = useState(false);
  const [clearFailed, setClearFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: next } = await apiClient.get("/api/admin/observability/snapshot?recentLimit=60&slowLimit=60&errorLimit=60");
      setData(next); setFailed(false);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { if (open) void load(); }, [open, beat, load]);

  const clear = async () => {
    try { await apiClient.delete("/api/admin/observability/requests"); setClearing(false); setClearFailed(false); await load(); } catch { setClearFailed(true); }
  };

  const wanted = find.trim().toLowerCase();
  const requests = view === "busy" ? [] : (data?.[view] ?? []).filter((item) => !wanted || `${item.method} ${item.path} ${item.statusCode} ${item.requestId}`.toLowerCase().includes(wanted));
  const routes = view === "busy" ? (data?.summary.topRoutes ?? []).filter((item) => !wanted || item.route.toLowerCase().includes(wanted)) : [];
  return (
    <section className={css.log}>
      <h2><button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><span>Request log</span><small>For whoever fixes the problem</small><ChevronDown aria-hidden /></button></h2>
      {open && failed && !data && <ProblemLine Icon={Unplug} compact cut title="The log did not load" right={{ label: "Try again", Icon: RefreshCw, onClick: load }} />}
      {open && !data && !failed && <p className={css.wait} role="status" aria-label="Loading the log"><i /></p>}
      {open && data && (
        <>
          <div className={css.tools}>
            <div role="group" aria-label="Which requests">{(Object.keys(VIEWS) as View[]).map((key) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{VIEWS[key]}</button>)}</div>
            <label><Search aria-hidden /><input value={find} onChange={(event) => setFind(event.target.value)} placeholder="Address, status or request id" aria-label="Search the log" /></label>
          </div>
          <ul className={css.requests}>
            {requests.map((item) => <li key={`${item.requestId}${item.timestamp}`} data-bad={item.statusCode >= 500 || undefined}><time>{second(item.timestamp)}</time><code>{item.method} {item.path}<small>{item.requestId}</small></code><b>{item.statusCode}</b><span>{speed(Math.round(item.durationMs))}</span></li>)}
            {routes.map((item) => <li key={item.route} data-bad={item.errors > 0 || undefined}><time>{count(item.count, "time")}</time><code>{item.route}<small>{item.errors ? `${count(item.errors, "error")}, ` : ""}{item.slowCount} slow</small></code><b>95%</b><span>{speed(Math.round(item.p95DurationMs))}</span></li>)}
            {!requests.length && !routes.length && <li className={css.nothing}>{wanted ? "Nothing matches." : view === "errors" ? "No errors since this server started." : view === "slow" ? "Nothing slow since this server started." : "No requests yet."}</li>}
          </ul>
          <p className={css.under}><span>{failed ? "Could not refresh. " : ""}{count(data.summary.requestsInWindow, "request")} kept, 95% within {speed(Math.round(data.summary.p95DurationMs))}, server up {uptime(data.summary.uptimeSeconds)}</span><a href="/api/admin/observability/prometheus" target="_blank" rel="noopener noreferrer">Raw figures</a><button type="button" onClick={() => { setClearFailed(false); setClearing(true); }}>Clear the log</button></p>
        </>
      )}
      <CenterModal review open={clearing} onClose={() => setClearing(false)} title="Clear the request log?" footer={<div className={css.answer}><button type="button" onClick={() => setClearing(false)}>Keep it</button><button type="button" data-main onClick={() => void clear()}>Clear it</button></div>}>
        <p className={css.plain}>This empties the list on this server only. Open problems, the audit log and server files stay.</p>
        {clearFailed && <p className={css.reason} role="alert">It was not cleared. Try again.</p>}
      </CenterModal>
    </section>
  );
}
