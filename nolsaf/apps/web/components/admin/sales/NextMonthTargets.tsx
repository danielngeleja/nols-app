"use client";

/**
 * Admin: next month's targets for every active partner, drafted by the system
 * (3-month average + 20%) and approved in one click. Edit any number first,
 * or untick a partner to leave them out.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import apiClient from "@/lib/apiClient";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { Find, Note, Waiting } from "./SalesCard";
import css from "./sales-card.module.css";

type Row = {
  partnerId: number;
  name: string;
  agentCode: string;
  region: string | null;
  team: string | null;
  history: number[];
  suggested: number;
  current: { target: number; setBy: string } | null;
};
type Data = { month: string; basedOn: string[]; partners: Row[] };

function monthName(key: string, style: "short" | "long" = "short") {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: style, ...(style === "long" ? { year: "numeric" } : {}), timeZone: "UTC" });
}

export default function NextMonthTargets() {
  const [data, setData] = useState<Data | null>(null);
  const [values, setValues] = useState<Record<number, string>>({});
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get("/api/admin/sales/targets/next-month");
      setData(data);
      setValues(Object.fromEntries((data.partners as Row[]).map((p) => [p.partnerId, String(p.current?.setBy === "ADMIN" ? p.current.target : p.suggested)])));
      // Already set by an admin: left out unless ticked again.
      setSkip(new Set((data.partners as Row[]).filter((p) => p.current?.setBy === "ADMIN").map((p) => p.partnerId)));
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Could not load next month's targets.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.partners ?? []).filter((p) => !q || [p.name, p.agentCode, p.region, p.team].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [data, query]);
  const chosen = (data?.partners ?? []).filter((p) => !skip.has(p.partnerId));
  const edited = chosen.filter((p) => Number(values[p.partnerId]) !== p.suggested).length;
  const eatDay = new Date(Date.now() + 3 * 3_600_000).getUTCDate();

  const approve = async () => {
    const items = chosen.map((p) => ({ partnerId: p.partnerId, target: Number(values[p.partnerId]) }));
    const bad = items.find((i) => !Number.isInteger(i.target) || i.target < 1 || i.target > 50);
    if (bad) return setError("Every target must be a whole number from 1 to 50.");
    if (!items.length) return setError("Tick at least one partner.");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data: out } = await apiClient.post("/api/admin/sales/targets/next-month", { items });
      setNotice(`${out.count} target${out.count === 1 ? "" : "s"} set for ${monthName(out.month, "long")}. Each partner has been told.`);
      await load();
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Could not approve the targets.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={pay.part} aria-label="Next month's targets">
      <div className={css.bar}>
        <h2>{data ? `Targets for ${monthName(data.month, "long")}` : "Next month's targets"}</h2>
        <span>{eatDay >= 25 ? "Ready to approve." : "Best approved after the 25th."} Drafted from the last 3 months, plus 20%.</span>
        <Find value={query} onChange={setQuery} hint="Find a partner" />
        <div><button type="button" className={pay.go} style={{ padding: "7px 14px", minHeight: 36 }} onClick={() => void approve()} disabled={busy || loading || !chosen.length}><CheckCircle2 aria-hidden />{busy ? "Approving" : `Approve ${chosen.length}`}</button></div>
      </div>
      <Note text={error} bad onClose={() => setError("")} />
      <Note text={notice} onClose={() => setNotice("")} />
      {loading && !data ? <Waiting label="Loading targets" /> : !rows.length ? (
        <p className={pay.none}>{data?.partners.length ? "No partner matches that search." : "No active partners yet."}</p>
      ) : (
        <div className={css.scroll} data-sheet>
          <table>
            <thead><tr><th>Partner</th><th>Team</th><th data-num>Last 3 months</th><th data-num>Already set</th><th data-num>{data ? monthName(data.month) : "Next"} target</th></tr></thead>
            <tbody>
              {rows.map((p) => {
                const on = !skip.has(p.partnerId), v = values[p.partnerId] ?? "", changed = Number(v) !== p.suggested;
                return (
                  <tr key={p.partnerId} data-off={!on || undefined}>
                    <td data-wide>
                      <label className={css.name} style={{ cursor: "pointer" }}>
                        <input type="checkbox" checked={on} onChange={() => setSkip((prev) => { const next = new Set(prev); if (next.has(p.partnerId)) next.delete(p.partnerId); else next.add(p.partnerId); return next; })} />
                        <div><b>{p.name}</b><small>{p.agentCode}{p.region ? ` · ${p.region}` : ""}</small></div>
                      </label>
                    </td>
                    <td data-name="Team">{p.team || "No team"}</td>
                    <td data-num data-name="Last 3 months">{[...p.history].reverse().join(" · ")}</td>
                    <td data-num data-name="Already set">{p.current ? <>{p.current.target}<small>{p.current.setBy === "ADMIN" ? "by NoLSAF" : p.current.setBy === "TEAM_LEAD" ? "by their lead" : "by default"}</small></> : "No"}</td>
                    <td data-num data-name="Target">
                      <input className={css.field} data-field-focus style={{ width: 62, textAlign: "right" }} value={v} disabled={!on} inputMode="numeric" aria-label={`Target for ${p.name}`} onChange={(e) => setValues((prev) => ({ ...prev, [p.partnerId]: e.target.value.replace(/\D/g, "").slice(0, 2) }))} />
                      {changed ? <small><button type="button" className={pay.plain} style={{ padding: 0, fontSize: 12, color: "#02665e" }} onClick={() => setValues((prev) => ({ ...prev, [p.partnerId]: String(p.suggested) }))}>Use {p.suggested}</button></small> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {edited ? <p className={css.foot}>{edited} {edited === 1 ? "target differs" : "targets differ"} from the draft. Each change is kept in the audit log.</p> : null}
    </section>
  );
}
