"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Fingerprint, KeyRound, Landmark, Lock, LogOut, MonitorSmartphone, Search, ShieldOff, Unlock } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useFinanceGrant } from "@/lib/useFinanceGrant";
import { Empty, ErrorNote, Loading, Panel, btn, btnPrimary, field } from "@/components/events/admin/ui";
import { IdentityChecks, MIN_RESET_REASON, checksAreEnough, type IdentityCheck } from "@/components/admin/SignInReset";
import ActionDialog from "./ActionDialog";
import { SeverityBadge } from "./SecurityIncidents";
import { STATUS_LABEL, ago, apiError, eat, type IncidentRow } from "./securityApi";

type Lookup = {
  user: { id: number; name: string | null; email: string | null; phone: string | null; role: string; isDisabled: boolean; suspendedAt: string | null; tokensValidAfter: string | null; twoFactorEnabled: boolean };
  sessions: Array<{ id: string; createdAt: string; lastSeenAt: string; revokedAt: string | null }>;
  signIns: Array<{ id: string; action: string; ip: string | null; device: string | null; success: boolean; method: string | null; at: string }>;
  incidents: IncidentRow[];
  passkeys: number;
  controls: { forceResetAt: string | null; stepUpUntil: string | null; stepUpSource: string | null };
  payouts: {
    owner: { held: boolean; at: string | null; reason: string | null } | null;
    sales: { partnerId: number; held: boolean; at: string | null; reason: string | null } | null;
  };
};

type Control = "force-reset" | "cancel-reset" | "step-up/clear" | "reset-mfa" | "hold" | "release";
const CONTROL_TEXT: Record<Control, { title: string; description: string; confirm: string; danger?: boolean; path: string }> = {
  "force-reset": { title: "Force a password reset", description: "Signs the account out everywhere. Password sign-in is refused until the person sets a new password through Forgot password. Codes and passkeys still work.", confirm: "Force reset", danger: true, path: "/accounts/force-reset" },
  "cancel-reset": { title: "Cancel the forced reset", description: "Password sign-in works again with the current password.", confirm: "Cancel reset", path: "/accounts/cancel-reset" },
  "step-up/clear": { title: "Clear the step-up", description: "A password alone is enough to sign in again.", confirm: "Clear step-up", path: "/accounts/step-up/clear" },
  "reset-mfa": { title: "Reset second factors", description: "Removes every passkey and the authenticator app, then signs the account out everywhere. The holder is told by SMS and email, and withdrawals wait. Use when a phone is lost or someone else may have added their own.", confirm: "Reset second factors", danger: true, path: "/accounts/reset-mfa" },
  hold: { title: "Hold payouts", description: "Withdrawals pause at once and nothing goes out automatically, for owner payouts and sales withdrawals alike.", confirm: "Hold payouts", danger: true, path: "/payouts/hold" },
  release: { title: "Release payouts", description: "Withdrawals and the automatic lane start again. Needs your finance code.", confirm: "Release", path: "/payouts/release" },
};

export default function SecuritySessions() {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<Lookup | null>(null);
  const [revoke, setRevoke] = useState<{ all: true } | { sessionId: string } | null>(null);
  const [control, setControl] = useState<Control | null>(null);
  const [checks, setChecks] = useState<IdentityCheck[]>([]);
  const finance = useFinanceGrant();

  const lookup = useCallback(async (value: string) => {
    const v = value.trim();
    if (!v) return;
    setBusy(true);
    setError(null);
    try {
      // Sent in the body, never the URL: the query is personal data.
      const r = await apiClient.post("/api/admin/security/users/lookup", { q: v });
      setData(r.data);
    } catch (err) {
      setData(null);
      setError(apiError(err, "No account matches."));
    } finally {
      setBusy(false);
    }
  }, []);

  // Opened from an incident: look up that account straight away.
  useEffect(() => {
    try {
      const pending = sessionStorage.getItem("security:lookup");
      if (pending) {
        sessionStorage.removeItem("security:lookup");
        setQ(pending);
        void lookup(pending);
      }
    } catch {
      /* storage blocked */
    }
  }, [lookup]);

  const live = data?.sessions.filter((s) => !s.revokedAt) ?? [];

  return (
    <div className="space-y-3">
      <form
        className="flex max-w-xl gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void lookup(q);
        }}
      >
        <input className={field} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Email, phone (+255...) or account number" aria-label="Find an account" />
        <button type="submit" className={btnPrimary} disabled={busy || !q.trim()}><Search className="h-4 w-4" />Find</button>
      </form>
      <p className="m-0 text-[11.5px] text-neutral-500">Each lookup is recorded in the audit log.</p>

      {error && <ErrorNote>{error}</ErrorNote>}
      {busy && !data && <Loading>Looking up</Loading>}

      {data && (
        <>
          <Panel
            title={data.user.name || data.user.email || data.user.phone || `Account ${data.user.id}`}
            hint={`${data.user.role.toLowerCase()} · ${data.user.email ?? "no email"} · ${data.user.phone ?? "no phone"}${data.user.twoFactorEnabled ? " · 2FA on" : " · 2FA off"}${data.user.suspendedAt ? " · suspended" : ""}${data.user.isDisabled ? " · disabled" : ""}`}
            action={live.length ? <button type="button" className={btn} onClick={() => setRevoke({ all: true })}><LogOut className="h-4 w-4" />Sign out everywhere</button> : null}
          >
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-md border border-solid border-neutral-200 px-3 py-2">
                <p className="m-0 text-[11px] text-neutral-500">Live sessions</p>
                <p className="m-0 text-[20px] font-bold tabular-nums">{live.length}</p>
              </div>
              <div className="rounded-md border border-solid border-neutral-200 px-3 py-2">
                <p className="m-0 text-[11px] text-neutral-500">Failed sign-ins (last 25)</p>
                <p className={`m-0 text-[20px] font-bold tabular-nums ${data.signIns.some((s) => !s.success) ? "text-rose-700" : ""}`}>{data.signIns.filter((s) => !s.success).length}</p>
              </div>
              <div className="rounded-md border border-solid border-neutral-200 px-3 py-2">
                <p className="m-0 text-[11px] text-neutral-500">Signed out everywhere</p>
                <p className="m-0 text-[13px] font-semibold">{eat(data.user.tokensValidAfter)}</p>
              </div>
            </div>
          </Panel>

          {data.user.role !== "ADMIN" && (() => {
            const p = data.payouts;
            const held = Boolean(p.owner?.held || p.sales?.held);
            const hasPayouts = Boolean(p.owner || p.sales);
            const heldAt = (p.owner?.held ? p.owner.at : p.sales?.at) ?? null;
            const factors = data.passkeys + (data.user.twoFactorEnabled ? 1 : 0);
            const c = data.controls;
            const tiles: Array<{ key: string; icon: typeof KeyRound; label: string; state: string; sub: string; on: boolean; action: React.ReactNode }> = [
              {
                key: "password", icon: KeyRound, label: "Password", on: Boolean(c.forceResetAt),
                state: c.forceResetAt ? "Reset forced" : "Normal",
                sub: c.forceResetAt ? `Since ${eat(c.forceResetAt)}, waiting for a new password` : "No reset required",
                action: c.forceResetAt
                  ? <button type="button" className={btn} onClick={() => setControl("cancel-reset")}>Cancel reset</button>
                  : <button type="button" className={btn} onClick={() => setControl("force-reset")}><KeyRound className="h-4 w-4" />Force reset</button>,
              },
              {
                key: "stepup", icon: Lock, label: "Step-up", on: Boolean(c.stepUpUntil),
                state: c.stepUpUntil ? "On" : "Off",
                sub: c.stepUpUntil ? `Password alone refused until ${eat(c.stepUpUntil)}${c.stepUpSource?.startsWith("rule:") ? `, by rule ${c.stepUpSource.slice(5)}` : ""}` : "Password alone works",
                action: c.stepUpUntil ? <button type="button" className={btn} onClick={() => setControl("step-up/clear")}>Clear</button> : null,
              },
              {
                key: "factors", icon: Fingerprint, label: "Second factors", on: false,
                state: String(factors),
                sub: factors ? `${data.passkeys} passkey${data.passkeys === 1 ? "" : "s"}${data.user.twoFactorEnabled ? ", authenticator app" : ""}` : "No passkey or app",
                action: factors ? <button type="button" className={btn} onClick={() => { setChecks([]); setControl("reset-mfa"); }}><ShieldOff className="h-4 w-4" />Reset</button> : null,
              },
              {
                key: "payouts", icon: Landmark, label: "Payouts", on: held,
                state: !hasPayouts ? "None" : held ? "On hold" : "Flowing",
                sub: !hasPayouts ? "No payouts on this account" : held ? `Since ${eat(heldAt)}` : "Withdrawals open",
                action: !hasPayouts ? null : held
                  ? <button type="button" className={btn} onClick={() => (finance.unlocked ? setControl("release") : finance.request())}><Unlock className="h-4 w-4" />Release</button>
                  : <button type="button" className={btn} onClick={() => setControl("hold")}><Landmark className="h-4 w-4" />Hold</button>,
              },
            ];
            const active = tiles.filter((t) => t.on);
            return (
              <Panel title="Controls" hint="What this account can do right now, and the responses you can take.">
                <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-solid border-neutral-200 px-4 py-3">
                  <div className="flex gap-1" aria-hidden>
                    {tiles.map((t) => <span key={t.key} className={`h-1.5 w-7 rounded-full ${t.on ? "bg-amber-500" : "bg-[#02665e]"}`} />)}
                  </div>
                  <p className="m-0 text-[14px] font-semibold text-neutral-900">{active.length ? `${tiles.length - active.length} of ${tiles.length} normal` : "All normal"}</p>
                  <p className="m-0 min-w-0 text-[12.5px] text-neutral-500">
                    {active.length ? active.map((t) => `${t.label}: ${t.state.toLowerCase()}`).join(" · ") : "No response is applied to this account."}
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {tiles.map((t) => {
                    const Icon = t.icon;
                    return (
                      <div key={t.key} className={`flex min-w-0 flex-col gap-2.5 rounded-xl border border-solid px-4 py-3.5 ${t.on ? "border-amber-400 bg-amber-50" : "border-neutral-200 bg-white"}`}>
                        <div className="flex items-center gap-2.5">
                          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${t.on ? "bg-amber-200 text-amber-900" : "bg-[#02665e]/[0.08] text-[#02665e]"}`}><Icon className="h-4 w-4" aria-hidden /></span>
                          <p className={`m-0 text-[12px] ${t.on ? "text-amber-800" : "text-neutral-500"}`}>{t.label}</p>
                        </div>
                        <p className={`m-0 text-[20px] font-bold leading-tight ${t.on ? "text-amber-900" : "text-neutral-900"}`}>{t.state}</p>
                        <p className={`m-0 min-h-[2.5em] text-[12px] leading-snug ${t.on ? "text-amber-800" : "text-neutral-500"}`}>{t.sub}</p>
                        {t.action && <div className="mt-auto">{t.action}</div>}
                      </div>
                    );
                  })}
                </div>
              </Panel>
            );
          })()}

          <div className="grid gap-3 xl:grid-cols-2">
            <Panel title="Sessions" flush>
              {!data.sessions.length ? (
                <Empty icon={<MonitorSmartphone className="h-5 w-5" />} title="No sessions recorded" />
              ) : (
                <ul className="m-0 list-none p-0">
                  {data.sessions.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 first:border-t-0">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${s.revokedAt ? "bg-neutral-300" : "bg-emerald-500"}`} aria-hidden />
                      <div className="min-w-0 flex-1 text-[12.5px]">
                        <p className="m-0 font-semibold text-neutral-900">{s.revokedAt ? `Ended ${eat(s.revokedAt)}` : `Active, seen ${ago(s.lastSeenAt)}`}</p>
                        <p className="m-0 text-[11.5px] text-neutral-500">Started {eat(s.createdAt)} · session {s.id.slice(0, 8)}</p>
                      </div>
                      {!s.revokedAt && <button type="button" className={btn} onClick={() => setRevoke({ sessionId: s.id })}>End</button>}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Sign-in history" hint="IP and device of each sign-in." flush>
              {!data.signIns.length ? (
                <Empty icon={<MonitorSmartphone className="h-5 w-5" />} title="No sign-ins recorded" />
              ) : (
                <ul className="m-0 list-none p-0">
                  {data.signIns.map((s) => (
                    <li key={s.id} className="flex items-start gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 first:border-t-0">
                      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${s.success ? "bg-emerald-500" : "bg-rose-500"}`} aria-hidden />
                      <div className="min-w-0 flex-1 text-[12.5px]">
                        <p className="m-0 font-semibold text-neutral-900">{s.action === "USER_LOGOUT" ? "Signed out" : s.success ? "Signed in" : "Failed sign-in"}{s.method ? ` · ${s.method}` : ""} <span className="font-normal text-neutral-500">{eat(s.at)}</span></p>
                        <p className="m-0 truncate font-mono text-[11.5px] text-neutral-500" title={s.device ?? undefined}>{s.ip ?? "no IP"} · {s.device ?? "unknown device"}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          {data.incidents.length > 0 && (
            <Panel title="Incidents about this account" flush>
              <ul className="m-0 list-none p-0">
                {data.incidents.map((i) => (
                  <li key={i.ref} className="flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 first:border-t-0">
                    <SeverityBadge s={i.severity} />
                    <p className="m-0 min-w-0 flex-1 truncate text-[12.5px]"><span className="font-semibold">{i.ruleTitle}</span> · {STATUS_LABEL[i.status]} · {ago(i.lastSeenAt)}</p>
                    <Link href={`/admin/security?incident=${encodeURIComponent(i.ref)}`} className={btn}>Open</Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <ActionDialog
            open={Boolean(revoke)}
            onClose={() => setRevoke(null)}
            danger
            title={revoke && "all" in revoke ? "Sign this account out everywhere" : "End this session"}
            description={revoke && "all" in revoke ? "Every session and live connection ends now." : "That device is signed out on its next request."}
            confirmLabel={revoke && "all" in revoke ? "Sign out everywhere" : "End session"}
            run={(reason) =>
              revoke && "all" in revoke
                ? apiClient.post("/api/admin/security/sessions/revoke-all", { userId: data.user.id, reason })
                : apiClient.post("/api/admin/security/sessions/revoke", { sessionId: revoke && "sessionId" in revoke ? revoke.sessionId : "", reason })
            }
            onDone={() => void lookup(String(data.user.id))}
          />
          <ActionDialog
            open={Boolean(control)}
            onClose={() => setControl(null)}
            danger={control ? CONTROL_TEXT[control].danger : false}
            title={control ? CONTROL_TEXT[control].title : ""}
            description={control ? CONTROL_TEXT[control].description : undefined}
            confirmLabel={control ? CONTROL_TEXT[control].confirm : ""}
            run={(reason) => apiClient.post(`/api/admin/security${CONTROL_TEXT[control!].path}`, { userId: data.user.id, reason, ...(control === "reset-mfa" ? { checks } : {}) })}
            ready={control !== "reset-mfa" || checksAreEnough(checks)}
            minReason={control === "reset-mfa" ? MIN_RESET_REASON : undefined}
            onDone={() => void lookup(String(data.user.id))}
          >
            {control === "reset-mfa" && <IdentityChecks value={checks} onChange={setChecks} />}
          </ActionDialog>
        </>
      )}
    </div>
  );
}
