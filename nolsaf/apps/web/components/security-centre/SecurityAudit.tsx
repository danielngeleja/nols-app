"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Cloud, Database, GitBranch, Link2, Loader2, Mail, ShieldCheck, Timer, XCircle } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { ErrorNote, Loading, Panel } from "@/components/events/admin/ui";
import ActionDialog from "./ActionDialog";
import { ago, apiError, eat, refreshSecurity, useOnSecurityRefresh, useSecurity } from "./securityApi";

type Chain = {
  chain: "SECURITY" | "FINANCIAL" | "COMPLIANCE";
  rows: string;
  verifiedRows: string | null;
  verifiedAt: string | null;
  broken: { row: string | null; reason: string } | null;
  lastLinkedAt: string | null;
  /** Rows after the newest outside anchor: not yet proof against a forger. */
  unanchored: string;
};
type Anchor = { date: string; digest: string; s3: boolean; emailed: boolean; at: string };
type External = { id: string; action: string; source: string; event: string | null; by: string | null; change: string | null; ip: string | null; at: string; failed: string | null; coveredByReleaseWindow: boolean };
type Audit = {
  migrated: boolean;
  chains: Chain[];
  anchors: Anchor[];
  anchorTargets: { s3: boolean; email: boolean; retainDays: number };
  outsideAnchor: { label: string; at: string } | null;
  outsideAnchorError: string | null;
  chainIncident: string | null;
  feeds: { aws: { configured: boolean; lastEventAt: string | null }; github: { configured: boolean; lastEventAt: string | null } };
  releaseWindow: { until: string; reason: string } | null;
  external: External[];
};
type VerifyResult = { at: string; anchor: { date: string } | null; anchorError: string | null; results: Array<{ chain: string; rows: number; ok: boolean; row: string | null; reason: string | null }> };

const CHAIN_LABEL: Record<Chain["chain"], { name: string; holds: string }> = {
  SECURITY: { name: "Security", holds: "Sign-ins, credentials, admin actions, outside doors" },
  FINANCIAL: { name: "Financial", holds: "Payments, payouts, refunds, invoices" },
  COMPLIANCE: { name: "Compliance", holds: "KYC and compliance decisions" },
};

const RISKY = new Set(["EXTERNAL_AWS_ROOT_SIGNIN", "EXTERNAL_AWS_ROOT_ACTIVITY", "EXTERNAL_AWS_IAM_CHANGE", "EXTERNAL_AWS_MONITORING_CHANGE", "EXTERNAL_AWS_PORT_OPENED", "EXTERNAL_AWS_DATA_SHARED", "EXTERNAL_GITHUB_ACCESS_CHANGE"]);
const actionLabel = (a: string) => a.replace(/^EXTERNAL_(AWS|GITHUB)_/, "").toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const fmt = (n: string | number) => Number(n).toLocaleString("en-US");

function Step({ on, icon: Icon, title, line }: { on: boolean; icon: typeof Database; title: string; line: string }) {
  return (
    <div className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-md border border-solid px-3 py-2.5 ${on ? "border-emerald-200 bg-emerald-50/60" : "border-dashed border-neutral-300 bg-white"}`}>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-md ${on ? "bg-[#02665e] text-white" : "bg-neutral-100 text-neutral-400"}`}><Icon className="h-4 w-4" aria-hidden /></span>
      <div className="min-w-0">
        <p className={`m-0 truncate text-[12.5px] font-semibold ${on ? "text-neutral-900" : "text-neutral-500"}`}>{title}</p>
        <p className="m-0 truncate text-[11px] text-neutral-500">{line}</p>
      </div>
    </div>
  );
}

export default function SecurityAudit() {
  const { access } = useSecurity();
  const [data, setData] = useState<Audit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<VerifyResult | null>(null);
  const [windowOpen, setWindowOpen] = useState(false);
  const [windowClose, setWindowClose] = useState(false);
  const [hours, setHours] = useState(3);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await apiClient.get("/api/admin/security/audit");
      setData(r.data);
    } catch (err) {
      setError(apiError(err, "Audit integrity could not load."));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useOnSecurityRefresh(load);

  const verify = async () => {
    setVerifying(true);
    setVerifyError(null);
    try {
      const r = await apiClient.post("/api/admin/security/audit/verify", {});
      setLastRun(r.data);
      refreshSecurity();
    } catch (err) {
      setVerifyError(apiError(err, "Verification did not run."));
    } finally {
      setVerifying(false);
    }
  };

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading>Reading the audit chains</Loading>;

  const canAct = Boolean(access?.canAct);
  const total = data.chains.reduce((n, c) => n + Number(c.rows), 0);
  const broken = data.chains.filter((c) => c.broken);
  const lastChecked = data.chains.map((c) => c.verifiedAt).filter(Boolean).sort().pop() ?? null;
  const latest = data.anchors[0] ?? null;

  const band = !data.migrated
    ? { tone: "border-neutral-200 bg-white", icon: <Link2 className="mt-0.5 h-5 w-5 shrink-0 text-neutral-500" aria-hidden />, title: "Audit chain not started", line: "Migration M2 is not applied yet. Once it is, new security, financial and compliance rows are linked within a minute." }
    : broken.length
      ? { tone: "border-rose-300 bg-rose-50", icon: <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" aria-hidden />, title: `${CHAIN_LABEL[broken[0].chain].name} chain broken${broken[0].broken?.row ? ` at row ${fmt(broken[0].broken.row)}` : ""}`, line: broken[0].broken?.reason ?? "" }
      : !data.anchorTargets.s3
        ? { tone: "border-amber-200 bg-amber-50", icon: <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden />, title: `${fmt(total)} recorded rows, links consistent, not forgery-proof`, line: "With no S3 anchor, someone with database access who re-hashes every later row passes this check. Set AUDIT_ANCHOR_S3_BUCKET to close it." }
        : { tone: "border-emerald-200 bg-emerald-50", icon: <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden />, title: `${fmt(total)} recorded rows, every link intact`, line: `${lastChecked ? `Last verified ${ago(lastChecked)}` : "Not verified yet"}. ${data.outsideAnchor ? `Anchored outside through ${data.outsideAnchor.label}.` : "Waiting for the first S3 anchor."} Verification runs every night after 02:00 EAT.` };

  return (
    <div className="space-y-3">
      <div className={`flex flex-wrap items-start gap-3 rounded-lg border border-solid px-4 py-3 ${band.tone}`}>
        {band.icon}
        <div className="min-w-0 flex-1 text-[12.5px] leading-5">
          <p className="m-0 text-[14px] font-semibold text-neutral-900">{band.title}</p>
          <p className="m-0 text-neutral-700">
            {band.line}
            {data.chainIncident && <> <Link href={`/admin/security?incident=${encodeURIComponent(data.chainIncident)}`} className="font-semibold text-rose-800 no-underline hover:underline">Open the R14 incident</Link></>}
          </p>
        </div>
        {data.migrated && (
          <button type="button" onClick={verify} disabled={verifying || !canAct} title={canAct ? undefined : "Sign in with your passkey within the last 5 minutes to run it"}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md border border-solid border-[#02665e] bg-[#02665e] px-3 text-[12.5px] font-semibold text-white hover:bg-[#015750] disabled:cursor-not-allowed disabled:opacity-50">
            {verifying ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ShieldCheck className="h-4 w-4" aria-hidden />}
            {verifying ? "Verifying" : "Run verification now"}
          </button>
        )}
      </div>

      {verifyError && <ErrorNote>{verifyError}</ErrorNote>}
      {lastRun && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-solid border-neutral-200 bg-white px-4 py-2.5 text-[12.5px]">
          <span className="font-semibold text-neutral-900">Verified {eat(lastRun.at)}</span>
          {lastRun.results.map((r) => (
            <span key={r.chain} className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11.5px] font-semibold ${r.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>
              {r.ok ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <XCircle className="h-3.5 w-3.5" aria-hidden />}
              {CHAIN_LABEL[r.chain as Chain["chain"]]?.name ?? r.chain} {fmt(r.rows)}{r.ok ? "" : `, row ${r.row ?? "?"}`}
            </span>
          ))}
          <span className="text-neutral-500">{lastRun.anchor ? `Checked against the S3 anchor of ${lastRun.anchor.date}` : "No outside anchor to compare with"}</span>
          {lastRun.anchorError && <span className="font-semibold text-rose-700">{lastRun.anchorError}</span>}
        </div>
      )}

      {data.migrated && (
        <div className="grid gap-3 md:grid-cols-3">
          {data.chains.map((c) => {
            const label = CHAIN_LABEL[c.chain];
            return (
              <div key={c.chain} className={`rounded-lg border border-solid bg-white px-4 py-3 ${c.broken ? "border-rose-300" : "border-neutral-200"}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="m-0 text-[12.5px] font-semibold text-neutral-900">{label.name}</p>
                  <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${c.broken ? "text-rose-700" : c.verifiedAt ? "text-emerald-700" : "text-neutral-500"}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${c.broken ? "bg-rose-500" : c.verifiedAt ? "bg-emerald-500" : "bg-neutral-300"}`} aria-hidden />
                    {c.broken ? "Broken" : c.verifiedAt ? "Intact" : "Not verified"}
                  </span>
                </div>
                <p className="m-0 mt-1 text-[26px] font-bold tabular-nums leading-tight text-neutral-900">{fmt(c.rows)}</p>
                <p className="m-0 text-[11.5px] text-neutral-500">{label.holds}</p>
                <p className="m-0 mt-2 text-[11.5px] text-neutral-600">
                  {c.broken ? <span className="font-semibold text-rose-700">{c.broken.reason}</span> : c.verifiedAt ? `Verified ${ago(c.verifiedAt)}` : "Waiting for the first check"}
                </p>
                {!c.broken && Number(c.unanchored) > 0 && (
                  <p className="m-0 mt-0.5 text-[11.5px] text-amber-700">
                    {data.anchorTargets.s3 ? `${fmt(c.unanchored)} since the last outside anchor` : `${fmt(c.unanchored)} not anchored outside`}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel title="Daily anchor" hint="Each day the chain heads are copied where the database cannot reach." flush>
          <div className="space-y-3 px-4 py-3">
            <div className="flex flex-col items-stretch gap-1.5 sm:flex-row sm:items-center">
              <Step on={data.migrated} icon={Database} title="Chain heads" line="Inside the database" />
              <ArrowRight className="hidden h-4 w-4 shrink-0 text-neutral-300 sm:block" aria-hidden />
              <Step on={data.anchorTargets.s3 && !data.outsideAnchorError} icon={Cloud} title="S3 Object Lock"
                line={!data.anchorTargets.s3 ? "Not set" : data.outsideAnchorError ? "Cannot read the bucket" : data.outsideAnchor ? `Hourly, last ${ago(data.outsideAnchor.at)}` : "Hourly, first one pending"} />
              <ArrowRight className="hidden h-4 w-4 shrink-0 text-neutral-300 sm:block" aria-hidden />
              <Step on={data.anchorTargets.email} icon={Mail} title="Security email" line={data.anchorTargets.email ? "Sent daily" : "Not set"} />
            </div>
            {data.outsideAnchorError && (
              <p className="m-0 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-800">
                The S3 anchor bucket could not be read ({data.outsideAnchorError}). Check the bucket name, region and the API's AWS permissions.
              </p>
            )}
            {!data.anchorTargets.s3 && (
              <p className="m-0 rounded-md border border-solid border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                {data.anchorTargets.email
                  ? "Only the daily email is outside the database, and a person has to compare it. Set AUDIT_ANCHOR_S3_BUCKET so verification checks an outside copy itself, every hour."
                  : "No outside copy yet. Set AUDIT_ANCHOR_S3_BUCKET (a bucket with Object Lock), or someone with full database access could rewrite history unnoticed."}
              </p>
            )}
            {data.anchors.length > 0 ? (
              <div>
                <div className="flex gap-1">
                  {[...data.anchors].reverse().map((a) => (
                    <div key={a.date} title={`${a.date}: ${a.digest.slice(0, 16)}`} className="min-w-0 flex-1">
                      <div className={`h-2 rounded-sm ${a.s3 || a.emailed ? "bg-[#02665e]" : "bg-amber-300"}`} />
                      <p className="m-0 mt-1 truncate text-center text-[10.5px] tabular-nums text-neutral-500">{a.date.slice(5)}</p>
                    </div>
                  ))}
                </div>
                {latest && (
                  <p className="m-0 mt-2 text-[11.5px] text-neutral-600">
                    Latest <span className="font-semibold text-neutral-900">{latest.date}</span> <span className="font-mono text-neutral-500">{latest.digest.slice(0, 16)}</span>
                    {latest.s3 ? " in S3" : ""}{latest.emailed ? `${latest.s3 ? "," : ""} emailed` : ""}{!latest.s3 && !latest.emailed ? " kept locally only" : ""}
                  </p>
                )}
              </div>
            ) : (
              <p className="m-0 text-[12px] text-neutral-500">{data.migrated ? "The first anchor is written within the hour." : "Anchors start with the chain."}</p>
            )}
          </div>
        </Panel>

        <Panel title="Outside doors" hint="AWS and GitHub changes, recorded into the security chain." flush>
          <div className="space-y-3 px-4 py-3">
            <div className="grid gap-1.5 sm:grid-cols-2">
              <Step on={data.feeds.aws.configured} icon={Cloud} title="AWS CloudTrail" line={!data.feeds.aws.configured ? "Not connected" : data.feeds.aws.lastEventAt ? `Last event ${ago(data.feeds.aws.lastEventAt)}` : "Connected, quiet"} />
              <Step on={data.feeds.github.configured} icon={GitBranch} title="GitHub" line={!data.feeds.github.configured ? "Not connected" : data.feeds.github.lastEventAt ? `Last event ${ago(data.feeds.github.lastEventAt)}` : "Connected, quiet"} />
            </div>
            <div className={`flex flex-wrap items-center gap-2 rounded-md border border-solid px-3 py-2 ${data.releaseWindow ? "border-amber-200 bg-amber-50" : "border-neutral-200 bg-neutral-50"}`}>
              <Timer className={`h-4 w-4 shrink-0 ${data.releaseWindow ? "text-amber-700" : "text-neutral-400"}`} aria-hidden />
              <p className="m-0 min-w-0 flex-1 text-[12px] text-neutral-700">
                {data.releaseWindow ? <>Release window open until <span className="font-semibold">{eat(data.releaseWindow.until)}</span>. Planned snapshots are recorded without an alert.</> : "Release window closed. Any database snapshot opens R19."}
              </p>
              {data.releaseWindow ? (
                <button type="button" onClick={() => setWindowClose(true)} disabled={!canAct} className="h-8 rounded-md border border-solid border-neutral-300 bg-white px-2.5 text-[12px] font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50">Close</button>
              ) : (
                <button type="button" onClick={() => setWindowOpen(true)} disabled={!canAct} className="h-8 rounded-md border border-solid border-[#02665e] bg-white px-2.5 text-[12px] font-semibold text-[#02665e] hover:bg-emerald-50 disabled:opacity-50">Open for a release</button>
              )}
            </div>
          </div>
          {data.external.length > 0 ? (
            <ul className="m-0 list-none border-0 border-t border-solid border-neutral-100 p-0">
              {data.external.slice(0, 12).map((e) => (
                <li key={e.id} className="flex items-start gap-2.5 border-0 border-t border-solid border-neutral-100 px-4 py-2 first:border-t-0">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${RISKY.has(e.action) && !e.failed ? "bg-rose-500" : e.coveredByReleaseWindow ? "bg-amber-400" : "bg-neutral-300"}`} aria-hidden />
                  <div className="min-w-0 flex-1 text-[12px]">
                    <p className="m-0 truncate"><span className="font-semibold text-neutral-900">{actionLabel(e.action)}</span> <span className="text-neutral-500">{e.event}{e.change ? ` ${e.change}` : ""}{e.failed ? ` (failed: ${e.failed})` : ""}</span></p>
                    <p className="m-0 truncate text-[11px] text-neutral-500">{e.by ?? "unknown"}{e.ip ? ` from ${e.ip}` : ""}</p>
                  </div>
                  <span className="shrink-0 whitespace-nowrap text-[11px] text-neutral-500">{ago(e.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 border-0 border-t border-solid border-neutral-100 px-4 py-3 text-[12px] text-neutral-500">
              {data.feeds.aws.configured || data.feeds.github.configured ? "No outside door events recorded yet." : "Connect AWS CloudTrail and GitHub to see console sign-ins, IAM changes, snapshots and deploy keys here."}
            </p>
          )}
        </Panel>
      </div>

      <ActionDialog
        open={windowOpen}
        onClose={() => setWindowOpen(false)}
        title="Open a release window"
        confirmLabel={`Open for ${hours} hour${hours === 1 ? "" : "s"}`}
        description="While it is open, a planned database snapshot is recorded without opening R19. Sharing a snapshot with anyone still opens it."
        run={(reason) => apiClient.post("/api/admin/security/release-window", { hours, reason })}
        onDone={load}
      >
        <div className="mb-3 flex gap-1.5" role="group" aria-label="Window length">
          {[1, 2, 3, 6].map((h) => (
            <button key={h} type="button" onClick={() => setHours(h)}
              className={`h-8 flex-1 rounded-md border border-solid text-[12.5px] font-semibold ${hours === h ? "border-[#02665e] bg-[#02665e] text-white" : "border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"}`}>
              {h}h
            </button>
          ))}
        </div>
      </ActionDialog>

      <ActionDialog
        open={windowClose}
        onClose={() => setWindowClose(false)}
        title="Close the release window"
        confirmLabel="Close window"
        description="Any database snapshot from now on opens R19."
        run={(reason) => apiClient.post("/api/admin/security/release-window/close", { reason })}
        onDone={load}
      />
    </div>
  );
}
