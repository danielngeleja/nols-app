"use client";

/**
 * Sales regions and regional leads (docs/SALES_REGIONS.md): each region's
 * lead, override, partners, teams and this month's target against confirmed
 * homes; set the lead, the override (finance code) and the target; map
 * partners and teams that have no region yet.
 */
import { Fragment, useCallback, useEffect, useState } from "react";
import { ChevronDown, CircleDashed, Flag, MapPinned, UserCheck, UserPlus, Users, Wand2, type LucideIcon } from "lucide-react";
import apiClient from "@/lib/apiClient";
import MoneyLine from "@/components/owner-payouts/MoneyLine";
import SalesCard, { Meter, Note, SalesLead, Waiting } from "@/components/admin/sales/SalesCard";
import css from "@/components/admin/sales/sales-card.module.css";
import pay from "@/components/owner-payouts/owner-payouts.module.css";

type Region = {
  code: string;
  name: string;
  status: "ACTIVE" | "PAUSED";
  overridePercent: number;
  lead: { code: string; name: string } | null;
  leadSince: string | null;
  partners: number;
  teams: number;
  month: string;
  target: number;
  targetSetByAdmin: boolean;
  confirmed: number;
};
type Payload = {
  month: string;
  regions: Region[];
  unassigned: { partners: Array<{ code: string; name: string; region: string | null; status: string }>; teams: Array<{ name: string; region: string | null; leadCode: string | null }> };
};
type View = "regions" | "unassigned";

type Stage = "NOBODY" | "LEADLESS" | "LED" | "REACHED";
const STAGES: Array<{ key: Stage; label: string; Icon: LucideIcon }> = [
  { key: "NOBODY", label: "Nobody there", Icon: CircleDashed },
  { key: "LEADLESS", label: "Needs a lead", Icon: UserPlus },
  { key: "LED", label: "Has a lead", Icon: UserCheck },
  { key: "REACHED", label: "Target reached", Icon: Flag },
];
const stageOf = (r: Region): Stage => (r.lead ? (r.target > 0 && r.confirmed >= r.target ? "REACHED" : "LED") : r.partners || r.teams ? "LEADLESS" : "NOBODY");

function initialsOf(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "RL";
}

function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
}

export default function SalesRegionsPage() {
  const [view, setView] = useState<View>("regions");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: payload } = await apiClient.get<Payload>("/api/admin/sales/regions");
      setData(payload);
      setError("");
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not load regions.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const autoAssign = async () => {
    setBusy(true);
    try {
      const { data: r } = await apiClient.post("/api/admin/sales/regions/auto-assign");
      setNotice(`Matched ${r.partnersAssigned} partners and ${r.teamsAssigned} teams. ${r.partnersLeft + r.teamsLeft} still need a region.`);
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not auto-assign.");
    } finally {
      setBusy(false);
    }
  };

  const assign = async (kind: "PARTNER" | "TEAM", code: string, region: string) => {
    try {
      await apiClient.post("/api/admin/sales/regions/assign", { kind, code, region });
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not assign.");
    }
  };

  const regions = data?.regions ?? [];
  const unassigned = (data?.unassigned.partners.length ?? 0) + (data?.unassigned.teams.length ?? 0);
  const led = regions.filter((r) => r.lead).length;

  const homes = regions.reduce((sum, r) => sum + r.confirmed, 0), aim = regions.reduce((sum, r) => sum + r.target, 0);
  const shown = stage ? regions.filter((r) => stageOf(r) === stage) : regions, month = data ? monthLabel(data.month) : "This month";
  const waiting = [
    ...(data?.unassigned.teams ?? []).filter((t) => t.leadCode).map((t) => ({ kind: "TEAM" as const, code: t.leadCode!, title: t.name, about: "Team", typed: t.region })),
    ...(data?.unassigned.partners ?? []).map((p) => ({ kind: "PARTNER" as const, code: p.code, title: p.name, about: p.code, typed: p.region })),
  ];

  return (
    <div className="w-full min-w-0">
      <SalesCard<View> title="Regions" says="Regional leads, their pay, and each region against its target for the month." onRefresh={() => void load()} loading={loading}
        tabs={[{ key: "regions", label: "Regions", Icon: MapPinned }, { key: "unassigned", label: "Without a region", Icon: Users, count: unassigned || undefined }]} tab={view} onTab={setView}>
        <Note text={error} bad onClose={() => setError("")} />
        <Note text={notice} onClose={() => setNotice("")} />
        {!data ? (loading ? <Waiting label="Loading regions" /> : null) : view === "regions" ? (
          <>
            <SalesLead label={`Homes in ${month}`} big={aim ? `${homes} of ${aim}` : `${homes} confirmed`} warm={led < regions.length} says={led < regions.length ? `${led} of ${regions.length} regions ${led === 1 ? "has" : "have"} a lead.` : "Every region has a lead."}>
              {unassigned ? <button type="button" className={pay.go} onClick={() => setView("unassigned")}>Place {unassigned} without a region</button> : null}
            </SalesLead>
            <MoneyLine label="How far each region has come" open={stage} onOpen={setStage} stops={STAGES.map(({ key, label, Icon }) => { const n = regions.filter((r) => stageOf(r) === key).length; return { key, label, Icon, amount: n, count: n, held: key === "LEADLESS", strong: key === "REACHED" }; })} />
            <section className={pay.part} aria-label="Regions">
              <div className={css.bar}><h2>{stage ? STAGES.find((s) => s.key === stage)?.label : "Every region"}</h2>{stage ? <button type="button" onClick={() => setStage(null)}>Show every region</button> : null}</div>
              <div className={css.scroll} data-sheet>
                <table>
                  <thead><tr><th>Region</th><th>Regional lead</th><th>Lead&apos;s share</th><th data-num>Partners</th><th data-num>Teams</th><th>{month}</th><th><span className="sr-only">Change</span></th></tr></thead>
                  <tbody>
                    {shown.map((r) => {
                      const expanded = open === r.code, toggle = () => setOpen(expanded ? null : r.code), percent = r.target ? Math.round((r.confirmed / r.target) * 100) : 0;
                      return (
                        <Fragment key={r.code}>
                          <tr data-open-row onClick={toggle}>
                            <td data-wide><div className={css.name}><i data-off={stageOf(r) === "NOBODY" || undefined} aria-hidden>{r.code}</i><div><b>{r.name}</b>{r.status === "PAUSED" ? <small data-bad>Paused</small> : null}</div></div></td>
                            <td data-name="Lead">{r.lead ? <><b>{r.lead.name}</b><small>{r.lead.code}</small></> : "Not chosen"}</td>
                            <td data-name="Lead's share">{r.overridePercent > 0 ? `${r.overridePercent}%` : "Not set"}</td>
                            <td data-num data-name="Partners">{r.partners}</td>
                            <td data-num data-name="Teams">{r.teams}</td>
                            <td data-name={month}>{r.target > 0 ? <><b>{r.confirmed}</b> of {r.target} homes<Meter percent={percent} /></> : "No target yet"}</td>
                            <td><button type="button" className={css.fold} aria-expanded={expanded} aria-label={`Change ${r.name}`} onClick={(e) => { e.stopPropagation(); toggle(); }}><ChevronDown aria-hidden /></button></td>
                          </tr>
                          {expanded ? <tr data-inside><td colSpan={7}><RegionEditor region={r} onSaved={(message) => { setNotice(message); void load(); }} onError={setError} /></td></tr> : null}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        ) : (
          <>
            <SalesLead label="Without a region" big={unassigned ? `${unassigned} to place` : "Everyone is placed"} warm={unassigned > 0} says={unassigned ? "Match them by the region they typed. Anything unclear stays here for you." : "Every partner and team has a region."}>
              {unassigned ? <button type="button" className={pay.go} onClick={() => void autoAssign()} disabled={busy}><Wand2 aria-hidden />{busy ? "Matching" : "Match them for me"}</button> : null}
            </SalesLead>
            {waiting.length ? (
              <section className={pay.part} aria-label="To place">
                <div className={css.scroll} data-sheet>
                  <table>
                    <thead><tr><th>Who</th><th>Region they typed</th><th>Region</th></tr></thead>
                    <tbody>
                      {waiting.map((item) => (
                        <tr key={`${item.kind}-${item.code}`}>
                          <td data-wide><div className={css.name}><i aria-hidden>{initialsOf(item.title)}</i><div><b>{item.title}</b><small>{item.about}</small></div></div></td>
                          <td data-name="They typed">{item.typed || "Nothing"}</td>
                          <td><select defaultValue="" onChange={(e) => e.target.value && void assign(item.kind, item.code, e.target.value)} className={css.field} style={{ maxWidth: 240 }} aria-label={`Region for ${item.title}`}><option value="" disabled>Choose a region</option>{regions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}
          </>
        )}
      </SalesCard>
    </div>
  );
}

function RegionEditor({ region: r, onSaved, onError }: { region: Region; onSaved: (message: string) => void; onError: (message: string) => void }) {
  const [leadCode, setLeadCode] = useState(r.lead?.code ?? "");
  const [percent, setPercent] = useState(String(r.overridePercent));
  const [reason, setReason] = useState("");
  const [target, setTarget] = useState(r.targetSetByAdmin ? String(r.target) : "");
  const [busy, setBusy] = useState("");

  const run = async (key: string, fn: () => Promise<unknown>, message: string) => {
    setBusy(key);
    try {
      await fn();
      onSaved(message);
    } catch (e: any) {
      if (e?.response?.status === 403 && e?.response?.data?.require2fa) {
        window.dispatchEvent(new CustomEvent("finance-grant-required"));
        onError("Verify with your finance code, then save the share again.");
      } else onError(e?.response?.data?.error || "Could not save.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className={css.form}>
      <div>
        <label htmlFor={`lead-${r.code}`}>Regional lead</label>
        <input id={`lead-${r.code}`} value={leadCode} onChange={(e) => setLeadCode(e.target.value.toUpperCase())} placeholder="Partner code" />
        <div className={css.acts}>
          <button type="button" className={pay.go} disabled={Boolean(busy) || !leadCode.trim()} onClick={() => void run("lead", () => apiClient.patch(`/api/admin/sales/regions/${r.code}`, { leadCode: leadCode.trim() }), "Regional lead saved. They were told.")}>Save lead</button>
          {r.lead ? <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => void run("lead", () => apiClient.patch(`/api/admin/sales/regions/${r.code}`, { leadCode: null }), "Regional lead removed.")}>Remove</button> : null}
        </div>
        <p>An active partner with a current contract, leading one region only.</p>
      </div>
      <div>
        <label htmlFor={`pct-${r.code}`}>Lead&apos;s share of partners&apos; commission (%)</label>
        <input id={`pct-${r.code}`} type="number" min={0} max={20} step={0.5} value={percent} onChange={(e) => setPercent(e.target.value)} />
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for the change" aria-label="Reason for the change" maxLength={300} />
        <div className={css.acts}><button type="button" className={pay.go} disabled={Boolean(busy) || reason.trim().length < 5} onClick={() => void run("pct", () => apiClient.put(`/api/admin/sales/regions/${r.code}/override`, { percent: Number(percent), reason }), "The lead's share was saved.")}>Save share</button></div>
        <p>Paid on each region partner&apos;s earnings, never their own. Needs the finance code.</p>
      </div>
      <div>
        <label htmlFor={`tgt-${r.code}`}>Homes to reach in {monthLabel(r.month)}</label>
        <input id={`tgt-${r.code}`} type="number" min={1} value={target} onChange={(e) => setTarget(e.target.value)} placeholder={`${r.target} from the partners' own targets`} />
        <div className={css.acts}>
          <button type="button" className={pay.go} disabled={Boolean(busy) || !Number(target)} onClick={() => void run("tgt", () => apiClient.put(`/api/admin/sales/regions/${r.code}/target`, { month: r.month, target: Number(target) }), "Target saved.")}>Save target</button>
          {r.targetSetByAdmin ? <button type="button" className={pay.ghost} disabled={Boolean(busy)} onClick={() => void run("tgt", () => apiClient.put(`/api/admin/sales/regions/${r.code}/target`, { month: r.month, target: null }), "Target back to the partners' total.")}>Use partners&apos; total</button> : null}
        </div>
        <p>Left empty, it is the sum of the partners&apos; own targets.</p>
      </div>
    </div>
  );
}
