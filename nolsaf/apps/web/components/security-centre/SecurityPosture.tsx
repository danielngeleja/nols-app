"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Server, XCircle } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { ErrorNote, Loading, Panel } from "@/components/events/admin/ui";
import { ago, apiError, eat, useOnSecurityRefresh } from "./securityApi";

type Flag = { name: string; state: string; safe: boolean; target: string; purpose: string };
type Finding = { id: string; severity: "critical" | "warning"; message: string };
type Instance = {
  instance: string;
  revision: string | null;
  nodeEnv: string;
  bootedAt: string;
  reportedAt: string;
  redis: string;
  storeMode: string;
  bootGuardMode: string;
  storeFallbacks: Record<string, number>;
  bootFindings: Finding[];
  flags: Flag[];
  azamDisburseCallbackAuth: string;
  expiring: Array<{ id: string; label: string; date: string; daysLeft: number }>;
  controlsHash: string;
};
type Posture = {
  instances: Instance[];
  drift: boolean;
  hashes: string[];
  revisions: string[];
  access: { interim: boolean; privilegedCount: number };
  alertEmailSet: boolean;
  tripwireKeySet: boolean;
  auditAnchorS3?: boolean;
  watchmen?: Array<{ key: string; label: string; at: string | null; ok: boolean }>;
  driftIncident: string | null;
  clientIp?: { configured: boolean; accepted: number; rejected: number; thisRequest: boolean };
};

/** One always-on guard and when it last ran. Green on watch, amber late, grey waiting. */
function Watch({ label, at, ok }: { label: string; at: string | null; ok: boolean }) {
  const tone = ok ? "bg-emerald-500" : at ? "bg-amber-400" : "bg-neutral-300";
  const state = ok ? "on watch" : at ? "running late" : "waiting";
  return (
    <div className="bg-white px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[10.5px] font-semibold uppercase tracking-[0.12em] text-neutral-500">{label}</span>
        <span className={`h-2 w-2 shrink-0 rounded-full ${tone}`} aria-hidden />
      </div>
      <p className="m-0 mt-2 text-[18px] font-bold leading-none tabular-nums text-neutral-900">{at ? ago(at) : "not yet"}</p>
      <p className="m-0 mt-1 truncate text-[11px] text-neutral-400">{at ? `${state} · ${eat(at)}` : state}</p>
    </div>
  );
}

function Line({ ok, warn, title, fix }: { ok: boolean; warn?: boolean; title: string; fix?: string }) {
  const Icon = ok ? CheckCircle2 : warn ? AlertTriangle : XCircle;
  return (
    <li className="flex items-start gap-2.5 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 first:border-t-0">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${ok ? "text-emerald-600" : warn ? "text-amber-600" : "text-rose-600"}`} aria-hidden />
      <div className="min-w-0 text-[12.5px]">
        <p className="m-0 font-semibold text-neutral-900">{title}</p>
        {!ok && fix && <p className="m-0 text-neutral-600">{fix}</p>}
      </div>
    </li>
  );
}

export default function SecurityPosture() {
  const [data, setData] = useState<Posture | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await apiClient.get("/api/admin/security/posture");
      setData(r.data);
    } catch (err) {
      setError(apiError(err, "Posture could not load."));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useOnSecurityRefresh(load);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading>Reading every live server</Loading>;

  const first = data.instances[0];
  const findings = data.instances.flatMap((i) => i.bootFindings.map((f) => ({ ...f, instance: i.instance })));
  const unsafeFlags = first ? first.flags.filter((f) => !f.safe) : [];
  const fallbacks = data.instances.reduce((n, i) => n + Object.values(i.storeFallbacks).reduce((a, b) => a + b, 0), 0);
  const redisDown = data.instances.filter((i) => i.redis !== "ready");

  const watchmen = data.watchmen ?? [];
  const watching = watchmen.filter((w) => w.ok).length;

  return (
    <div className="space-y-3">
      {watchmen.length > 0 && (
        <section className="overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-0 border-b border-solid border-neutral-100 px-4 py-2.5">
            <div className="min-w-0">
              <p className="m-0 text-[13px] font-bold text-neutral-900">Watchmen</p>
              <p className="m-0 text-[11.5px] text-neutral-500">When each silent-attack guard last ran. A tile that falls behind is the warning: it means a guard stopped watching.</p>
            </div>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${watching === watchmen.length ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
              {watching} of {watchmen.length} on watch
            </span>
          </div>
          <div className="grid grid-cols-2 gap-px bg-neutral-100 sm:grid-cols-3 xl:grid-cols-5">
            {watchmen.map((w) => (
              <Watch key={w.key} label={w.label} at={w.at} ok={w.ok} />
            ))}
          </div>
        </section>
      )}

      <div className={`flex items-start gap-3 rounded-lg border border-solid px-4 py-3 ${data.drift ? "border-rose-300 bg-rose-50" : "border-emerald-200 bg-emerald-50"}`}>
        {data.drift ? <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden />}
        <div className="min-w-0 text-[12.5px] leading-5">
          <p className="m-0 text-[14px] font-semibold text-neutral-900">
            {data.drift ? `Servers disagree: ${data.hashes.length} different security setups across ${data.instances.length} servers` : `${data.instances.length} live server${data.instances.length === 1 ? "" : "s"}, one security setup`}
          </p>
          <p className="m-0 text-neutral-700">
            {data.drift
              ? "One server runs with different settings. Compare the flags below and fix the environment of the odd one out."
              : data.revisions.length > 1
                ? `${data.revisions.length} code revisions are live, which is normal during a rolling deploy.`
                : "Every server reports the same flags, store mode and callback protection."}
            {data.driftIncident && <> <Link href={`/admin/security?incident=${encodeURIComponent(data.driftIncident)}`} className="font-semibold text-rose-800">Open the R13 incident</Link></>}
          </p>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel title="Controls" hint="Each failed line says what to set." flush>
          <ul className="m-0 list-none p-0">
            <Line ok={!findings.some((f) => f.severity === "critical")} title={findings.length ? `${findings.length} boot finding${findings.length === 1 ? "" : "s"}` : "Boot checks passed"} fix={findings.map((f) => f.message).join(" ")} />
            <Line ok={first?.bootGuardMode === "enforce"} warn title={`Boot guard: ${first?.bootGuardMode ?? "unknown"}`} fix="Once the boot findings are fixed, set SECURITY_BOOT_GUARD=enforce so a server with a default secret refuses to start." />
            {data.clientIp && (
              <Line
                ok={data.clientIp.thisRequest}
                title={data.clientIp.thisRequest ? "Visitor addresses verified from the website" : "Visitor addresses not verified"}
                fix={
                  !data.clientIp.configured
                    ? "Set INTERNAL_PROXY_SECRET on the API, and the same value on the website (Vercel). Until then IP rules, blocks and the allowlist see the website's address, not the visitor's."
                    : data.clientIp.rejected > 0
                      ? `The API rejected ${data.clientIp.rejected} signed addresses since boot: INTERNAL_PROXY_SECRET differs between the website (Vercel) and the API.`
                      : "Set the same INTERNAL_PROXY_SECRET on the website (Vercel) and redeploy it. Until then IP rules, blocks and the allowlist see the website's address."
                }
              />
            )}
            <Line ok={!redisDown.length} title={redisDown.length ? `Shared store not ready on ${redisDown.length} server${redisDown.length === 1 ? "" : "s"}` : "Shared store (Redis) ready everywhere"} fix="Security counters fall back to one server's memory while Redis is down. Check REDIS_URL and the Redis host." />
            <Line ok={fallbacks === 0} warn title={fallbacks ? `${fallbacks} memory fallbacks since boot` : "No memory fallbacks since boot"} fix="Some security checks ran on one server's memory. Rule R12 opens an incident for each server." />
            <Line ok={first?.storeMode === "strict"} warn title={`Store mode: ${first?.storeMode ?? "unknown"}`} fix="Switch SECURITY_STORE_MODE=strict after 7 days with Redis healthy on every server." />
            <Line ok={first?.azamDisburseCallbackAuth !== "none"} title={`AzamPay payout callbacks: ${first?.azamDisburseCallbackAuth === "none" ? "not protected" : `protected by ${first?.azamDisburseCallbackAuth.replace("_", " ")}`}`} fix="Set AZAMPAY_DISBURSE_CALLBACK_SECRET or AZAMPAY_DISBURSE_CALLBACK_ALLOWED_IPS." />
            <Line ok={!data.access.interim} warn title={data.access.interim ? "PRIVILEGED_ADMIN_IDS not set (interim access)" : `${data.access.privilegedCount} privileged admins`} fix="Set PRIVILEGED_ADMIN_IDS to at least two admin ids to turn on two-person control." />
            <Line ok={data.alertEmailSet} title={data.alertEmailSet ? "P1 alerts go to the security email" : "No security email for P1 alerts"} fix="Set SECURITY_ALERT_EMAIL so P1 incidents reach you outside the app." />
            {data.auditAnchorS3 !== undefined && (
              <Line ok={data.auditAnchorS3} title={data.auditAnchorS3 ? "Audit log anchored outside the database every hour" : "Audit log not anchored outside the database"} fix="Set AUDIT_ANCHOR_S3_BUCKET (an S3 bucket with Object Lock). Without it, someone with database access can rewrite the audit log and re-hash it so verification still passes." />
            )}
            <Line ok={data.tripwireKeySet} warn title={data.tripwireKeySet ? "Tripwires have their own key" : "Tripwires are keyed from the session secret"} fix="Set SECURITY_TRIPWIRE_KEY before arming tripwires, so rotating JWT_SECRET does not disarm them." />
          </ul>
        </Panel>

        <div className="space-y-3">
          <Panel title="Flags" hint={first ? "Security switches and their safe production value." : undefined} flush>
            {!first ? null : (
              <ul className="m-0 list-none p-0">
                {(unsafeFlags.length ? unsafeFlags : first.flags).slice(0, 30).map((f) => (
                  <li key={f.name} className="flex items-start gap-2.5 border-0 border-t border-solid border-neutral-100 px-4 py-2 first:border-t-0">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${f.safe ? "bg-emerald-500" : "bg-rose-500"}`} aria-hidden />
                    <div className="min-w-0 text-[12px]">
                      <p className="m-0"><span className="font-mono font-semibold text-neutral-900">{f.name}</span> <span className="text-neutral-500">is {f.state}{f.safe ? "" : `, should be ${f.target}`}</span></p>
                      <p className="m-0 text-[11.5px] text-neutral-500">{f.purpose}</p>
                    </div>
                  </li>
                ))}
                {unsafeFlags.length > 0 && <li className="border-0 border-t border-solid border-neutral-100 px-4 py-2 text-[11.5px] text-neutral-500">Showing the {unsafeFlags.length} unsafe flag{unsafeFlags.length === 1 ? "" : "s"}; {first.flags.length - unsafeFlags.length} others are safe.</li>}
              </ul>
            )}
          </Panel>

          {first?.expiring.length ? (
            <Panel title="Dates that break things" flush>
              <ul className="m-0 list-none p-0">
                {first.expiring.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 first:border-t-0">
                    <span className={`min-w-[3.5rem] text-center text-[18px] font-bold tabular-nums ${e.daysLeft < 30 ? "text-rose-700" : e.daysLeft < 90 ? "text-amber-700" : "text-neutral-800"}`}>{e.daysLeft}</span>
                    <p className="m-0 min-w-0 flex-1 text-[12.5px]"><span className="font-semibold">{e.label}</span> <span className="text-neutral-500">days left, by {e.date}</span></p>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
      </div>

      <Panel title="Live servers" hint="Each server reports every minute; one that stops reporting drops off after 3 minutes." flush>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] border-collapse text-left text-[12.5px]">
            <thead className="bg-neutral-50 text-[11px] text-neutral-600">
              <tr>
                <th className="px-3 py-2 font-semibold">Server</th>
                <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Code</th>
                <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Setup</th>
                <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Redis</th>
                <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Up since</th>
                <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Reported</th>
              </tr>
            </thead>
            <tbody>
              {data.instances.map((i) => (
                <tr key={i.instance} className="border-0 border-t border-solid border-neutral-100">
                  <td className="px-3 py-2"><span className="inline-flex items-center gap-1.5 font-mono text-[11.5px]"><Server className="h-3.5 w-3.5 text-neutral-400" aria-hidden />{i.instance}</span></td>
                  <td className="px-3 py-2 font-mono text-[11.5px]">{i.revision ? i.revision.slice(0, 8) : "unknown"}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${data.drift ? "bg-rose-50 text-rose-800" : "bg-neutral-100 text-neutral-700"}`}>{i.controlsHash.slice(0, 8)}</span>
                  </td>
                  <td className={`px-3 py-2 ${i.redis === "ready" ? "text-emerald-700" : "font-semibold text-rose-700"}`}>{i.redis}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-neutral-600">{eat(i.bootedAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-neutral-600">{ago(i.reportedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
