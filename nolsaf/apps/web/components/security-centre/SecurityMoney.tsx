"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Landmark, Lock, ShieldCheck, Unlock } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useFinanceGrant } from "@/lib/useFinanceGrant";
import { Empty, ErrorNote, Loading, Panel, btn } from "@/components/events/admin/ui";
import ActionDialog from "./ActionDialog";
import { SeverityBadge } from "./SecurityIncidents";
import { STATUS_LABEL, ago, apiError, eat, useOnSecurityRefresh, type IncidentRow } from "./securityApi";

type Hold = { userId: number; name: string; role: string | null; kind: "owner" | "sales"; at: string; reason: string | null; byRule: boolean; agentCode?: string };
type Change = { id: string; userId: number; name: string; role: string | null; at: string; ip: string | null };
type Money = { financeUnlocked: boolean; holds: Hold[]; destinationChanges: Change[]; incidents: IncidentRow[] };

export default function SecurityMoney() {
  const [data, setData] = useState<Money | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: "hold" | "release"; userId: number; name: string } | null>(null);
  const finance = useFinanceGrant();

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await apiClient.get("/api/admin/security/money");
      setData(r.data);
    } catch (err) {
      setError(apiError(err, "Money safety could not load."));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useOnSecurityRefresh(load);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading>Loading payout holds</Loading>;

  const held = new Set(data.holds.map((h) => h.userId));
  const release = (h: Hold) => {
    if (!finance.unlocked) return finance.request();
    setDialog({ kind: "release", userId: h.userId, name: h.name });
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel
          title="Payouts on hold"
          hint="A hold pauses withdrawals and keeps the account out of the automatic lane. Releasing one lets money move again, so it needs your finance code."
          action={<span className={`inline-flex items-center gap-1.5 rounded-md border border-solid px-2 py-1 text-[11px] font-semibold ${finance.unlocked ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-neutral-200 bg-neutral-50 text-neutral-600"}`}>{finance.unlocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}{finance.unlocked ? `Finance unlocked until ${finance.untilLabel} EAT` : "Finance locked"}</span>}
          flush
        >
          {!data.holds.length ? (
            <Empty icon={<ShieldCheck className="h-5 w-5" />} title="No payouts are on hold" />
          ) : (
            <ul className="m-0 list-none p-0">
              {data.holds.map((h) => (
                <li key={`${h.kind}:${h.userId}`} className="flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-3 first:border-t-0">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-md ${h.byRule ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}><Landmark className="h-4 w-4" aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[13px] font-semibold text-neutral-900">
                      {h.name} <span className="font-normal text-neutral-500">· {h.kind === "owner" ? "owner payouts" : `sales withdrawals${h.agentCode ? ` (${h.agentCode})` : ""}`}</span>
                      {h.byRule && <span className="ml-2 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">By a rule</span>}
                    </p>
                    <p className="m-0 truncate text-[11.5px] text-neutral-500" title={h.reason ?? undefined}>Since {eat(h.at)} · {h.reason ?? "no reason recorded"}</p>
                  </div>
                  <button type="button" className={btn} onClick={() => release(h)}>Release</button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Takeover and cash-out alerts" hint="Open R3 and R4 incidents." flush>
          {!data.incidents.length ? (
            <Empty icon={<ShieldCheck className="h-5 w-5" />} title="None open" />
          ) : (
            <ul className="m-0 list-none p-0">
              {data.incidents.map((i) => (
                <li key={i.ref} className="flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 first:border-t-0">
                  <SeverityBadge s={i.severity} />
                  <p className="m-0 min-w-0 flex-1 truncate text-[12.5px]"><span className="font-semibold">{i.ruleTitle}</span> · {i.subjectLabel} · {STATUS_LABEL[i.status]} · {ago(i.lastSeenAt)}</p>
                  <Link href={`/admin/security?incident=${encodeURIComponent(i.ref)}`} className={btn}>Open</Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Payout destinations changed in the last 7 days" hint="A new destination followed by a quick withdrawal is the classic takeover. Hold first if something looks wrong." flush>
        {!data.destinationChanges.length ? (
          <Empty icon={<ShieldCheck className="h-5 w-5" />} title="No destination changes this week" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-left text-[12.5px]">
              <thead className="bg-neutral-50 text-[11px] text-neutral-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Account</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Changed</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">From IP</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {data.destinationChanges.map((c) => (
                  <tr key={c.id} className="border-0 border-t border-solid border-neutral-100">
                    <td className="px-3 py-2"><span className="font-semibold text-neutral-900">{c.name}</span> <span className="text-neutral-500">{c.role ? c.role.toLowerCase() : ""}</span></td>
                    <td className="whitespace-nowrap px-3 py-2 text-neutral-700" title={eat(c.at)}>{ago(c.at)}</td>
                    <td className="px-3 py-2 font-mono text-[11.5px] text-neutral-600">{c.ip ?? ""}</td>
                    <td className="px-3 py-2 text-right">
                      {held.has(c.userId) ? <span className="text-[11.5px] font-semibold text-amber-800">On hold</span> : <button type="button" className={btn} onClick={() => setDialog({ kind: "hold", userId: c.userId, name: c.name })}>Hold payouts</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <ActionDialog
        open={dialog?.kind === "hold"}
        onClose={() => setDialog(null)}
        danger
        title={`Hold payouts for ${dialog?.name ?? ""}`}
        description="Withdrawals pause at once and nothing goes out automatically. The person sees that their account is under review and their balance is safe."
        confirmLabel="Hold payouts"
        run={(reason) => apiClient.post("/api/admin/security/payouts/hold", { userId: dialog!.userId, reason })}
        onDone={() => void load()}
      />
      <ActionDialog
        open={dialog?.kind === "release"}
        onClose={() => setDialog(null)}
        title={`Release payouts for ${dialog?.name ?? ""}`}
        description="Withdrawals and the automatic lane start again. Only release once you know the account is in its owner's hands."
        confirmLabel="Release"
        run={(reason) => apiClient.post("/api/admin/security/payouts/release", { userId: dialog!.userId, reason })}
        onDone={() => void load()}
      />
    </div>
  );
}
