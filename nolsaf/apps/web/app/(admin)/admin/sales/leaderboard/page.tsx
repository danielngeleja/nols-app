"use client";

/**
 * Admin leaderboard: real names, full point breakdown, badges, team ranking,
 * exclusions with a reason, and a CSV export. Past months show the result
 * frozen when the month closed.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Award, ChevronLeft, ChevronRight, Download, Medal, Trophy } from "lucide-react";
import apiClient from "@/lib/apiClient";
import LeaderboardExclusionDialog from "@/components/admin/sales/LeaderboardExclusionDialog";
import { StepLine } from "@/components/account-security/parts";
import SalesCard, { Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import pay from "@/components/owner-payouts/owner-payouts.module.css";
import { plainCell } from "@/lib/csvText";

type Breakdown = { confirmed: number; live: number; visits: number; flaggedVisits: number; revenuePoints: number; denials: number; reversalPoints: number };
type Entry = {
  partnerId: number;
  rank: number | null;
  points: number;
  breakdown: Breakdown | null;
  name: string;
  agentCode: string;
  region: string | null;
  level: string | null;
  target: number | null;
  excluded: boolean;
  excludedReason: string | null;
  badges: string[];
};
type Board = { month: string; live: boolean; closed: boolean; entries: Entry[] };
type Team = { id: number; name: string; rank: number; points: number; lead: { name: string }; members: Array<{ partnerId: number }>; topTeam?: { month: string } | null };

/** "2026-10" as "Oct 2026". */
function shortMonth(key: string) {
  const [y, m] = key.split("-").map(Number);
  return y && m ? new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }) : key;
}

const BADGE_TEXT: Record<string, string> = { TOP_1: "1st", TOP_2: "2nd", TOP_3: "3rd", RISING_STAR: "Rising star", MOST_TRUSTED: "Most trusted" };

function monthKeyNow() {
  const eat = new Date(Date.now() + 3 * 3_600_000);
  return `${eat.getUTCFullYear()}-${String(eat.getUTCMonth() + 1).padStart(2, "0")}`;
}
function shift(key: string, delta: number) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function monthName(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

export default function AdminSalesLeaderboardPage() {
  const current = monthKeyNow();
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => shift(current, -i)), [current]);
  const [month, setMonth] = useState(current);
  const [board, setBoard] = useState<Board | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [asking, setAsking] = useState<Entry | null>(null);
  const [dialogError, setDialogError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [b, t] = await Promise.all([
        apiClient.get<Board>("/api/admin/sales/leaderboard", { params: { month } }),
        month === current ? apiClient.get("/api/admin/sales/teams") : Promise.resolve({ data: { teams: [] } }),
      ]);
      setBoard(b.data);
      setTeams((t as any).data.teams ?? []);
    } catch (cause: any) {
      setError(cause?.response?.data?.error || "Could not load the leaderboard.");
    } finally {
      setLoading(false);
    }
  }, [month, current]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleExclusion = (entry: Entry) => {
    setDialogError("");
    setAsking(entry);
  };

  const confirmExclusion = async (reason: string) => {
    if (!asking) return;
    setBusy(asking.partnerId);
    setDialogError("");
    try {
      await apiClient.post(`/api/admin/sales/leaderboard/${asking.excluded ? "restore" : "exclude"}`, { salesPartnerId: asking.partnerId, month, reason });
      setAsking(null);
      await load();
    } catch (cause: any) {
      setDialogError(cause?.response?.data?.error || "That did not work. Nothing was changed.");
    } finally {
      setBusy(null);
    }
  };

  const exportCsv = () => {
    if (!board) return;
    const head = ["Rank", "Name", "ID number", "Region", "Level", "Points", "Confirmed", "Live", "Visits", "Flagged visits", "Revenue points", "Owner denials", "Reversal points", "Target", "Badges", "Excluded reason"];
    const rows = board.entries.map((e) => [
      e.rank ?? "", e.name, e.agentCode, e.region ?? "", e.level ?? "", e.points,
      e.breakdown?.confirmed ?? "", e.breakdown?.live ?? "", e.breakdown?.visits ?? "", e.breakdown?.flaggedVisits ?? "",
      e.breakdown?.revenuePoints ?? "", e.breakdown?.denials ?? "", e.breakdown?.reversalPoints ?? "",
      e.target ?? "", (e.badges || []).map((b) => BADGE_TEXT[b] ?? b).join(" "), e.excludedReason ?? "",
    ]);
    const csv = [head, ...rows].map((r) => r.map((v) => `"${plainCell(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `NoLSAF-sales-leaderboard-${month}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const people = board?.entries ?? [], top = people.filter((e) => !e.excluded && e.rank !== null && e.points > 0).sort((x, y) => x.rank! - y.rank!).slice(0, 3);
  const icons = [Trophy, Medal, Award], places = ["1st", "2nd", "3rd"];

  return (
    <div className="w-full min-w-0">
      <SalesCard title="Leaderboard" says="Verified results only. Partners see first names and points; you see everything." onRefresh={() => void load()} loading={loading}>
        <Note text={error} bad />
        <SalesLead label={month === current ? "Live now" : board?.closed ? "Final result" : "Not closed yet"} big={monthName(month)} says={top.length ? `${top[0].name} leads with ${top[0].points.toLocaleString("en-US")} points.` : loading ? "Counting the points." : "No points yet."}>
          <button type="button" className={pay.ghost} onClick={() => setMonth(shift(month, -1))} disabled={month === months[months.length - 1]} aria-label="Previous month"><ChevronLeft aria-hidden /></button>
          <button type="button" className={pay.ghost} onClick={() => setMonth(shift(month, 1))} disabled={month === current} aria-label="Next month"><ChevronRight aria-hidden /></button>
          <button type="button" className={pay.ghost} onClick={exportCsv} disabled={!people.length}><Download aria-hidden />Export CSV</button>
        </SalesLead>
        {top.length ? <StepLine label="The top three" steps={top.map((e, i) => ({ Icon: icons[i], name: e.name, text: `${places[e.rank! - 1] ?? `${e.rank}th`}, ${e.points.toLocaleString("en-US")} points`, strong: i === 0 }))} /> : null}

        {month === current && teams.length ? (
          <section className={pay.part} aria-label="Teams">
            <div className={css.bar}><h2>Teams</h2></div>
            <div className={css.scroll} data-sheet>
              <table>
                <thead><tr><th>Team</th><th>Lead</th><th data-num>Members</th><th>Won</th><th data-num>Points</th></tr></thead>
                <tbody>
                  {teams.map((t) => (
                    <tr key={t.id}>
                      <td data-wide><div className={css.name}><i aria-hidden>{t.rank}</i><b>{t.name}</b></div></td>
                      <td data-name="Lead">{t.lead.name}</td>
                      <td data-num data-name="Members">{t.members.length}</td>
                      <td data-name="Won">{t.topTeam ? <span className={css.tag}><Trophy aria-hidden />Top team, {shortMonth(t.topTeam.month)}</span> : "Not yet"}</td>
                      <td data-num data-name="Points"><b>{t.points.toLocaleString("en-US")}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <section className={pay.part} aria-label="Partners">
          <div className={css.bar}><h2>Partners</h2>{people.length ? <span>{people.length}</span> : null}</div>
          {loading && !board ? <Waiting label="Loading the leaderboard" /> : !people.length ? <p className={pay.none}>No results for this month.</p> : (
            <div className={css.scroll} data-sheet>
              <table>
                <thead><tr><th>Partner</th><th data-num>Confirmed</th><th data-num>Live</th><th data-num>Visits</th><th data-num>From revenue</th><th data-num>Taken away</th><th>Badges</th><th data-num>Points</th><th><span className="sr-only">Exclude</span></th></tr></thead>
                <tbody>
                  {people.map((e) => {
                    const b = e.breakdown, lost = b ? [b.denials ? `${b.denials} denied` : "", b.reversalPoints ? `${b.reversalPoints} points` : ""].filter(Boolean).join(", ") : "";
                    return (
                      <tr key={e.partnerId} data-off={e.excluded || undefined}>
                        <td data-wide><div className={css.name}><i data-off={e.excluded || undefined} aria-hidden>{e.excluded ? "-" : e.rank}</i><div><b>{e.name}</b><small>{e.agentCode} · {e.region || "No region"}{e.target ? ` · target ${e.target}` : ""}</small>{e.excluded && e.excludedReason ? <small data-bad>Excluded: {e.excludedReason}</small> : null}</div></div></td>
                        <td data-num data-name="Confirmed">{b?.confirmed ?? "-"}</td>
                        <td data-num data-name="Live">{b?.live ?? "-"}</td>
                        <td data-num data-name="Visits">{b?.visits ?? "-"}{b?.flaggedVisits ? <small data-bad>{b.flaggedVisits} flagged</small> : null}</td>
                        <td data-num data-name="From revenue">{b?.revenuePoints ?? "-"}</td>
                        <td data-num data-name="Taken away" data-bad={Boolean(lost) || undefined}>{lost || (b ? 0 : "-")}</td>
                        <td data-name="Badges">{(e.badges || []).length ? e.badges.map((badge) => <span key={badge} className={css.tag}>{BADGE_TEXT[badge] ?? badge}</span>) : "None"}</td>
                        <td data-num data-name="Points"><b>{e.points.toLocaleString("en-US")}</b></td>
                        <td data-num>{board?.live ? <button type="button" className={pay.plain} style={{ padding: 0, color: e.excluded ? "#02665e" : "#8a4526" }} onClick={() => toggleExclusion(e)} disabled={busy === e.partnerId}>{e.excluded ? "Restore" : "Exclude"}</button> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </SalesCard>
      {asking ? (
        <LeaderboardExclusionDialog
          target={asking}
          monthLabel={monthName(month)}
          busy={busy === asking.partnerId}
          error={dialogError}
          onCancel={() => setAsking(null)}
          onConfirm={(reason) => void confirmExclusion(reason)}
        />
      ) : null}
    </div>
  );
}
