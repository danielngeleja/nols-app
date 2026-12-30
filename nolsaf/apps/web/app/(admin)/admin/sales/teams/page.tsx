"use client";

/**
 * Team health: which teams are doing well and why. Per member, not totals,
 * so size never beats quality. Read only; leads get the weekly tip and admins
 * the at-risk alert automatically (lib/salesTeamHealth.ts).
 */
import { Fragment, useCallback, useEffect, useState } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronDown, HeartHandshake, HeartPulse, Minus, ShieldAlert, Sprout, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import SalesCard, { Dot, Meter, Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import NextMonthTargets from "@/components/admin/sales/NextMonthTargets";

type Label = "STRONG" | "STEADY" | "NEEDS_SUPPORT" | "AT_RISK";
type Team = {
  teamId: number;
  name: string;
  region: string | null;
  lead: { name: string; agentCode: string };
  members: number;
  label: Label;
  score: number;
  reasons: string[];
  tip: string | null;
  metrics: {
    pointsThisMonth: number;
    perMemberLastMonth: number;
    perMemberBefore: number | null;
    trendPercent: number | null;
    conversionPercent: number | null;
    leadsOpened90d: number;
    confirmed90d: number;
    qualityIssues: number;
    pausedMembers: number;
    openLeads: number;
    staleLeads: number;
    activePercent: number | null;
  };
};
type Data = { teams: Team[]; counts: Record<Label, number> };

const STAGES: Array<{ key: Label; text: string; Icon: LucideIcon; held?: boolean; tone?: "good" | "held" }> = [
  { key: "AT_RISK", text: "At risk", Icon: ShieldAlert, held: true, tone: "held" },
  { key: "NEEDS_SUPPORT", text: "Needs support", Icon: HeartHandshake, held: true, tone: "held" },
  { key: "STEADY", text: "Steady", Icon: Sprout },
  { key: "STRONG", text: "Strong", Icon: HeartPulse, tone: "good" },
];

function Trend({ value }: { value: number | null }) {
  if (value === null) return <>New</>;
  const Icon = value > 2 ? ArrowUpRight : value < -2 ? ArrowDownRight : Minus;
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 3, color: value < -2 ? "#a03a0d" : value > 2 ? "#02665e" : undefined }}><Icon size={14} aria-hidden />{value > 0 ? "+" : ""}{value}%</span>;
}

const pct = (v: number | null) => (v === null ? "Too early" : `${v}%`);

export default function AdminSalesTeamHealthPage() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [stage, setStage] = useState<Label | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await apiClient.get("/api/admin/sales/team-health");
      setData(response.data);
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Could not load team health.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const counts = data?.counts, teams = data?.teams ?? [];
  const risk = counts?.AT_RISK ?? 0, support = counts?.NEEDS_SUPPORT ?? 0;
  // The team to talk to first: the lowest score in the worst group.
  const worst = teams.filter((t) => t.label === (risk ? "AT_RISK" : "NEEDS_SUPPORT")).sort((a, b) => a.score - b.score)[0];
  const shown = stage ? teams.filter((t) => t.label === stage) : teams;

  return (
    <div className="w-full min-w-0">
      <SalesCard title="Team health" says="Counted per member, so a big team never beats a good one." onRefresh={() => void load()} loading={loading}>
        <Note text={error} bad />
        {!data ? (loading ? <Waiting label="Loading teams" /> : null) : (
          <>
            <SalesLead label="Teams" big={risk ? `${risk} at risk` : support ? `${support} ${support === 1 ? "needs" : "need"} support` : teams.length ? "All doing well" : "No teams yet"} warm={Boolean(worst)}
              says={worst ? `${worst.name}: ${worst.reasons[0] ?? "the lowest score now"}` : teams.length ? "Every team is steady or strong." : "Appoint a team lead from Sales partners."}>
              {worst ? <button type="button" className={pay.go} onClick={() => { setStage(null); setOpen(worst.teamId); }}>See why</button> : null}
            </SalesLead>
            <MoneyLine label="Teams by health" open={stage} onOpen={setStage} stops={STAGES.map(({ key, text, Icon, held }) => ({ key, label: text, Icon, amount: counts?.[key] ?? 0, count: counts?.[key] ?? 0, held, strong: key === "STRONG" }))} />
            {teams.length ? (
              <section className={pay.part} aria-label="Teams">
                <div className={css.bar}><h2>{stage ? STAGES.find((s) => s.key === stage)?.text : "Healthiest first"}</h2>{stage ? <button type="button" onClick={() => setStage(null)}>Show every team</button> : null}</div>
                <div className={css.scroll} data-sheet>
                  <table>
                    <thead><tr><th>Team</th><th>Health</th><th data-num>Points each, last month</th><th data-num>Trend</th><th data-num>Leads won, 90 days</th><th data-num>Leads moving</th><th data-num>Quality issues</th><th data-num>Points this month</th><th><span className="sr-only">Why</span></th></tr></thead>
                    <tbody>
                      {shown.map((t) => {
                        const label = STAGES.find((s) => s.key === t.label), expanded = open === t.teamId, toggle = () => setOpen(expanded ? null : t.teamId), m = t.metrics;
                        return (
                          <Fragment key={t.teamId}>
                            <tr data-open-row onClick={toggle}>
                              <td data-wide><b>{t.name}</b><small>{t.lead.name} leads {t.members} active</small></td>
                              <td data-name="Health"><Dot tone={label?.tone}>{label?.text ?? t.label}</Dot><Meter percent={t.score} held={label?.held} /><small>{t.score} of 100</small></td>
                              <td data-num data-name="Points each, last month"><b>{m.perMemberLastMonth.toLocaleString("en-US")}</b></td>
                              <td data-num data-name="Trend"><Trend value={m.trendPercent} /></td>
                              <td data-num data-name="Leads won, 90 days">{pct(m.conversionPercent)}<small>{m.confirmed90d} of {m.leadsOpened90d}</small></td>
                              <td data-num data-name="Leads moving">{pct(m.activePercent)}<small data-bad={m.staleLeads > 0 || undefined}>{m.staleLeads} stuck of {m.openLeads}</small></td>
                              <td data-num data-name="Quality issues" data-bad={m.qualityIssues > 0 || undefined}>{m.qualityIssues}{m.pausedMembers ? <small data-bad>{m.pausedMembers} paused</small> : null}</td>
                              <td data-num data-name="Points this month">{m.pointsThisMonth.toLocaleString("en-US")}</td>
                              <td><button type="button" className={css.fold} aria-expanded={expanded} aria-label={`Why ${t.name} is ${label?.text.toLowerCase()}`} onClick={(e) => { e.stopPropagation(); toggle(); }}><ChevronDown aria-hidden /></button></td>
                            </tr>
                            {expanded ? (
                              <tr data-inside><td colSpan={9}>
                                <div className={css.why}>
                                  <div><h3>Why</h3><ul>{t.reasons.map((r) => <li key={r}>{r}</li>)}</ul></div>
                                  <div><h3>Tip for the lead this week</h3><p>{t.tip || "Nothing pressing. Keep the team's pace."}</p></div>
                                  <p>Points each the month before: {m.perMemberBefore ?? "not enough history"}. The score counts points 40, leads won 20, leads moving 20 and quality 20.</p>
                                </div>
                              </td></tr>
                            ) : null}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className={css.foot}>A lead whose team needs support gets one tip a week by itself. A team with a paused member or a flagged visit cannot win Top team.</p>
              </section>
            ) : null}
          </>
        )}
        <NextMonthTargets />
      </SalesCard>
    </div>
  );
}
