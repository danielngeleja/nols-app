"use client";

import { useCallback, useEffect, useState } from "react";
import { Crosshair, Plus } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { Empty, ErrorNote, Loading, Panel, btn, field } from "@/components/events/admin/ui";
import ActionDialog from "./ActionDialog";
import { SeverityBadge } from "./SecurityIncidents";
import { apiError, eat, useOnSecurityRefresh, type Severity } from "./securityApi";

type Mode = "OFF" | "OBSERVE" | "ENFORCE";
type Rule = {
  key: string;
  title: string;
  severity: Severity;
  watches: string;
  enforce: string | null;
  alwaysOn: boolean;
  mode: Mode;
  thresholds: Record<string, number>;
  defaults: Record<string, number>;
  updatedAt: string | null;
  last30Days: { total: number; falsePositive: number; open: number };
};
type Tripwire = { id: number; kind: "IDENTIFIER" | "SECRET" | "LINK"; label: string; active: boolean; hitCount: number; lastHitAt: string | null; createdAt: string };

const MODE_STYLE: Record<Mode, string> = {
  OFF: "border-neutral-200 bg-neutral-100 text-neutral-500",
  OBSERVE: "border-sky-200 bg-sky-50 text-sky-800",
  ENFORCE: "border-[#02665e] bg-[#02665e] text-white",
};
const KIND_TEXT: Record<Tripwire["kind"], string> = {
  IDENTIFIER: "Sign-in email or phone",
  SECRET: "API key or bearer token",
  LINK: "Signed link token",
};
/** Plain labels and units for every threshold the API returns. */
const THRESHOLD: Record<string, { label: string; unit: string }> = {
  accounts: { label: "Accounts per IP", unit: "accounts" },
  ips: { label: "IPs per account", unit: "IPs" },
  denials: { label: "Refusals", unit: "times" },
  failures: { label: "Failures", unit: "times" },
  exports: { label: "Exports", unit: "exports" },
  perIp: { label: "Codes per IP", unit: "codes" },
  perForeignPrefix: { label: "Codes per foreign prefix", unit: "codes" },
  perHomePrefix: { label: "Codes to +255", unit: "codes" },
  ipsPerToken: { label: "IPs per link", unit: "IPs" },
  invalidPerIp: { label: "Bad links per IP", unit: "links" },
  windowMinutes: { label: "Within", unit: "min" },
  tokenWindowMinutes: { label: "Link window", unit: "min" },
  invalidWindowMinutes: { label: "Bad link window", unit: "min" },
  blockMinutes: { label: "Block for", unit: "min" },
  pauseMinutes: { label: "Pause for", unit: "min" },
  minutes: { label: "Drift lasting", unit: "min" },
  windowHours: { label: "Within", unit: "hours" },
  dayStartHour: { label: "Working day starts", unit: "h EAT" },
  dayEndHour: { label: "Working day ends", unit: "h EAT" },
  days: { label: "Unused for", unit: "days" },
};
const thresholdLabel = (k: string) => THRESHOLD[k]?.label ?? k.replace(/([A-Z])/g, " $1").toLowerCase();
const thresholdUnit = (k: string) => THRESHOLD[k]?.unit ?? "";
/** "Block the IP for blockMinutes" becomes "Block the IP for 60 min". */
const fillEnforce = (text: string, values: Record<string, number>) =>
  text.replace(/\b(blockMinutes|pauseMinutes)\b/g, (k) => `${values[k] ?? "?"} ${thresholdUnit(k)}`);

export default function SecurityRules() {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [tripwires, setTripwires] = useState<Tripwire[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ rule: Rule; mode: Mode; thresholds: Record<string, number> } | null>(null);
  const [adding, setAdding] = useState<{ kind: Tripwire["kind"]; value: string; label: string } | null>(null);
  const [disabling, setDisabling] = useState<Tripwire | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [r, t] = await Promise.all([apiClient.get("/api/admin/security/rules"), apiClient.get("/api/admin/security/tripwires")]);
      setRules(r.data.rules);
      setTripwires(t.data.tripwires);
    } catch (err) {
      setError(apiError(err, "Rules could not load."));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useOnSecurityRefresh(load);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!rules || !tripwires) return <Loading>Loading rules</Loading>;

  return (
    <div className="space-y-3">
      <Panel title="Detection rules" hint="Every rule starts in OBSERVE: it opens incidents and takes no action. Switch one to ENFORCE only after its false positives have been looked at." flush>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] border-collapse text-left text-[12.5px]">
            <thead className="bg-neutral-50 text-[11px] text-neutral-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Rule</th>
                <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Mode</th>
                <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Thresholds</th>
                <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 text-right font-semibold">30 days</th>
                <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 text-right font-semibold">False positive</th>
                <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.key} className="border-0 border-t border-solid border-neutral-100 align-top">
                  <td className="px-3 py-2.5">
                    <div className="flex items-start gap-2">
                      <SeverityBadge s={r.severity} />
                      <div className="min-w-0">
                        <p className="m-0 font-semibold text-neutral-900">{r.key} {r.title}</p>
                        <p className="m-0 max-w-md text-[11.5px] text-neutral-500">{r.watches}</p>
                        <p className="m-0 mt-0.5 max-w-md text-[11.5px] text-neutral-400">{r.enforce ? `Enforce: ${fillEnforce(r.enforce, r.thresholds)}` : "Observe only: no automatic response is built"}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5"><span className={`inline-flex rounded-md border border-solid px-2 py-0.5 text-[11px] font-bold ${MODE_STYLE[r.mode]}`}>{r.mode}</span></td>
                  <td className="px-3 py-2.5 text-[11.5px] text-neutral-700">
                    {Object.keys(r.thresholds).length ? Object.entries(r.thresholds).map(([k, v]) => (
                      <span key={k} className="mb-1 mr-1 inline-block rounded bg-neutral-100 px-1.5 py-0.5">{thresholdLabel(k)} <strong className="tabular-nums">{v}</strong> {thresholdUnit(k)}</span>
                    )) : <span className="text-neutral-400">fixed</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{r.last30Days.total}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${r.last30Days.falsePositive ? "font-semibold text-amber-700" : "text-neutral-400"}`}>{r.last30Days.falsePositive}</td>
                  <td className="px-3 py-2.5 text-right">
                    <button type="button" className={btn} onClick={() => setEditing({ rule: r, mode: r.mode, thresholds: { ...r.thresholds } })}>Change</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Tripwires"
        hint="Decoy values no real person ever sends: a fake admin email, an unused API key planted where a leak would expose it, a link nobody was given. Any use opens a P1 at once. Only a keyed hash is stored."
        action={<button type="button" className={btn} onClick={() => setAdding({ kind: "IDENTIFIER", value: "", label: "" })}><Plus className="h-4 w-4" />Arm a tripwire</button>}
        flush
      >
        {!tripwires.length ? (
          <Empty icon={<Crosshair className="h-5 w-5" />} title="No tripwires armed">Start with a decoy admin email that exists nowhere except an old backup or a fake staff list.</Empty>
        ) : (
          <ul className="m-0 list-none p-0">
            {tripwires.map((t) => (
              <li key={t.id} className="flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-3 first:border-t-0">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-md ${t.hitCount ? "bg-rose-600 text-white" : "bg-neutral-100 text-neutral-500"}`}><Crosshair className="h-4 w-4" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[13px] font-semibold text-neutral-900">{t.label}{!t.active && <span className="ml-2 text-[11px] font-normal text-neutral-400">disabled</span>}</p>
                  <p className="m-0 text-[11.5px] text-neutral-500">{KIND_TEXT[t.kind]} · armed {eat(t.createdAt)} · {t.hitCount ? `touched ${t.hitCount} times, last ${eat(t.lastHitAt)}` : "never touched"}</p>
                </div>
                {t.active && <button type="button" className={btn} onClick={() => setDisabling(t)}>Disable</button>}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <ActionDialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `${editing.rule.key} ${editing.rule.title}` : ""}
        description={editing?.rule.enforce ? `In ENFORCE this rule will: ${fillEnforce(editing.rule.enforce, editing.thresholds)}.` : "This rule can only observe until its automatic response is built."}
        confirmLabel="Save rule"
        run={(reason) => apiClient.put(`/api/admin/security/rules/${editing!.rule.key}`, { mode: editing!.mode, thresholds: editing!.thresholds, reason })}
        onDone={() => void load()}
      >
        {editing && (
          <div className="mb-3 space-y-3">
            <div role="radiogroup" aria-label="Mode" className="flex gap-1.5">
              {(["OFF", "OBSERVE", "ENFORCE"] as Mode[]).map((m) => {
                const disabled = (m === "ENFORCE" && !editing.rule.enforce) || (m === "OFF" && editing.rule.alwaysOn);
                const on = editing.mode === m;
                return (
                  <button key={m} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => setEditing({ ...editing, mode: m })}
                    className={`h-9 flex-1 rounded-md border border-solid text-[12px] font-bold disabled:cursor-not-allowed disabled:opacity-40 ${on ? MODE_STYLE[m] : "border-neutral-200 bg-white text-neutral-600"}`}>
                    {m}
                  </button>
                );
              })}
            </div>
            {Object.keys(editing.thresholds).length > 0 && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2">
                {Object.entries(editing.thresholds).map(([k, v]) => {
                  const changed = v !== editing.rule.defaults[k];
                  return (
                    <label key={k} className={`min-w-0 rounded-md border border-solid px-3 py-2 ${changed ? "border-[#02665e]/40 bg-[#02665e]/[0.04]" : "border-neutral-200 bg-white"}`}>
                      <span className="block truncate text-[11.5px] font-semibold text-neutral-600">{thresholdLabel(k)}</span>
                      <span className="mt-1 flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          inputMode="numeric"
                          className="h-8 w-full min-w-0 rounded border border-solid border-neutral-300 bg-white px-2 text-[14px] font-semibold tabular-nums text-neutral-900 outline-none focus:border-[#02665e] focus:ring-2 focus:ring-[#02665e]/15"
                          value={Number.isFinite(v) ? v : ""}
                          onChange={(e) => setEditing({ ...editing, thresholds: { ...editing.thresholds, [k]: Number(e.target.value) } })}
                        />
                        <span className="shrink-0 text-[11.5px] text-neutral-500">{thresholdUnit(k)}</span>
                      </span>
                      <span className="mt-1 block text-[11px] text-neutral-400">{changed ? <>Default {editing.rule.defaults[k]}</> : "Default"}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </ActionDialog>

      <ActionDialog
        open={Boolean(adding)}
        onClose={() => setAdding(null)}
        title="Arm a tripwire"
        description="Type the decoy once. It is hashed on the server and never stored, shown or logged again, so keep your own record of where you planted it."
        confirmLabel="Arm tripwire"
        run={(reason) => apiClient.post("/api/admin/security/tripwires", { ...adding, reason })}
        onDone={() => void load()}
      >
        {adding && (
          <div className="mb-3 space-y-2">
            <label className="block text-[12px] font-semibold text-neutral-700">
              Kind
              <select className={`${field} mt-1`} value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as Tripwire["kind"] })}>
                {(Object.keys(KIND_TEXT) as Tripwire["kind"][]).map((k) => <option key={k} value={k}>{KIND_TEXT[k]}</option>)}
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-neutral-700">
              Decoy value
              <input className={`${field} mt-1 font-mono`} value={adding.value} onChange={(e) => setAdding({ ...adding, value: e.target.value })} autoComplete="off" spellCheck={false} />
            </label>
            <label className="block text-[12px] font-semibold text-neutral-700">
              Where it is planted (shown in incidents)
              <input className={`${field} mt-1`} value={adding.label} onChange={(e) => setAdding({ ...adding, label: e.target.value })} maxLength={120} placeholder="For example: fake admin in the 2025 staff sheet" />
            </label>
          </div>
        )}
      </ActionDialog>

      <ActionDialog
        open={Boolean(disabling)}
        onClose={() => setDisabling(null)}
        danger
        title={`Disable "${disabling?.label ?? ""}"`}
        description="A disabled tripwire no longer fires. Its history stays."
        confirmLabel="Disable"
        run={(reason) => apiClient.post("/api/admin/security/tripwires/disable", { id: disabling!.id, reason })}
        onDone={() => void load()}
      />
    </div>
  );
}
