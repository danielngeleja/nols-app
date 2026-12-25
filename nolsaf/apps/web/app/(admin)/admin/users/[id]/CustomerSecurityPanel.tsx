"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Globe, LogOut, MonitorSmartphone, ShieldCheck } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { Empty, ErrorNote, Loading, Panel, btn } from "@/components/events/admin/ui";
import ActionDialog from "@/components/security-centre/ActionDialog";
import { SeverityBadge } from "@/components/security-centre/SecurityIncidents";
import { STATUS_LABEL, SecurityContext, ago, apiError, eat, useSecurityPulse, type IncidentRow } from "@/components/security-centre/securityApi";

/** GET /api/admin/security/customers/:id */
type CustomerSecurity = {
  isSelf: boolean;
  sessions: Array<{ id: string; createdAt: string; lastSeenAt: string }>;
  signIns: Array<{ id: string; action: string; ip: string | null; device: string | null; success: boolean; at: string }>;
  addresses: Array<{ ip: string; count: number; lastSeenAt: string }>;
  incidents: { about: IncidentRow[]; sameIp: Array<IncidentRow & { sharedIp: string }> };
};

const row = "flex items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-2.5 first:border-t-0";

function Alert({ incident, sharedIp }: { incident: IncidentRow; sharedIp?: string }) {
  return (
    <li className={row}>
      <SeverityBadge s={incident.severity} />
      <div className="min-w-0 flex-1 text-[12.5px]">
        <p className="m-0 truncate font-semibold text-neutral-900">{incident.ruleTitle}</p>
        <p className="m-0 truncate text-[11.5px] text-neutral-500">
          {sharedIp ? <>Same IP <span className="font-mono">{sharedIp}</span></> : "About this account"} · {STATUS_LABEL[incident.status]} · {eat(incident.lastSeenAt)}
        </p>
      </div>
      <Link href={`/admin/security?incident=${encodeURIComponent(incident.ref)}`} className={btn}>Open</Link>
    </li>
  );
}

export default function CustomerSecurityPanel({ userId }: { userId: number }) {
  const [data, setData] = useState<CustomerSecurity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [signOut, setSignOut] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await apiClient.get<CustomerSecurity>(`/api/admin/security/customers/${userId}`);
      setData(r.data);
      setError(null);
      setDenied(false);
    } catch (err: any) {
      setDenied(err?.response?.status === 403);
      setError(apiError(err, "Could not load the security record."));
    }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  // The Security Centre's own access check, renewed every minute, so an action
  // locks when the passkey sign-in is older than 5 minutes.
  const pulse = useSecurityPulse();

  if (denied) return <Empty icon={<ShieldCheck className="h-5 w-5" />} title="Sign in with your passkey to see this">IP addresses and alerts are open only to admins with Security Centre access.</Empty>;
  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading>Loading security record</Loading>;

  const alerts = data.incidents.about.length + data.incidents.sameIp.length;
  return (
    <SecurityContext.Provider value={pulse}>
      <div className="space-y-3 [&_*]:box-border">
        {error && <ErrorNote>{error}</ErrorNote>}
        <Panel title="Alerts" hint="A shared IP is a clue, not proof. Many people can use one mobile network address." flush>
          {!alerts ? (
            <Empty icon={<ShieldCheck className="h-5 w-5" />} title="No alerts found" />
          ) : (
            <ul className="m-0 list-none p-0">
              {data.incidents.about.map((i) => <Alert key={i.ref} incident={i} />)}
              {data.incidents.sameIp.map((i) => <Alert key={i.ref} incident={i} sharedIp={i.sharedIp} />)}
            </ul>
          )}
        </Panel>

        <div className="grid gap-3 xl:grid-cols-2">
          <Panel title="Sign-in history" hint="IP and device of each sign-in." flush>
            {!data.signIns.length ? (
              <Empty icon={<MonitorSmartphone className="h-5 w-5" />} title="No sign-ins recorded" />
            ) : (
              <ul className="m-0 list-none p-0">
                {data.signIns.map((s) => (
                  <li key={s.id} className={row}>
                    <span className={`h-2 w-2 shrink-0 rounded-full ${s.action === "USER_LOGOUT" ? "bg-neutral-300" : s.success ? "bg-emerald-500" : "bg-rose-500"}`} aria-hidden />
                    <div className="min-w-0 flex-1 text-[12.5px]">
                      <p className="m-0 font-semibold text-neutral-900">{s.action === "USER_LOGOUT" ? "Signed out" : s.success ? "Signed in" : "Failed sign-in"} <span className="font-normal text-neutral-500">{eat(s.at)}</span></p>
                      <p className="m-0 truncate font-mono text-[11.5px] text-neutral-500" title={s.device ?? undefined}>{s.ip ?? "no IP"} · {s.device ?? "unknown device"}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <div className="space-y-3">
            <Panel title="Active sessions" flush>
              {!data.sessions.length ? (
                <Empty icon={<MonitorSmartphone className="h-5 w-5" />} title="Not signed in anywhere" />
              ) : (
                <>
                  <ul className="m-0 list-none p-0">
                    {data.sessions.map((s) => (
                      <li key={s.id} className={row}>
                        <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden />
                        <div className="min-w-0 flex-1 text-[12.5px]">
                          <p className="m-0 font-semibold text-neutral-900">Seen {ago(s.lastSeenAt)}</p>
                          <p className="m-0 text-[11.5px] text-neutral-500">Started {eat(s.createdAt)}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {!data.isSelf && (
                    <div className="flex flex-wrap items-center gap-3 border-0 border-t border-solid border-neutral-100 px-4 py-3">
                      <button type="button" className={btn} onClick={() => setSignOut(true)}><LogOut className="h-4 w-4" />Sign out everywhere</button>
                      {pulse.access && !pulse.access.canAct && <p className="m-0 min-w-0 flex-1 text-[11.5px] text-neutral-500">Needs a passkey sign-in from the last 5 minutes.</p>}
                    </div>
                  )}
                </>
              )}
            </Panel>
            <Panel title="IP addresses used" flush>
              {!data.addresses.length ? (
                <Empty icon={<Globe className="h-5 w-5" />} title="No IP recorded" />
              ) : (
                <ul className="m-0 list-none p-0">
                  {data.addresses.map((a) => (
                    <li key={a.ip} className={row}>
                      <p className="m-0 min-w-0 flex-1 break-all font-mono text-[12.5px] text-neutral-900">{a.ip}</p>
                      <p className="m-0 shrink-0 text-[11.5px] text-neutral-500">{a.count} {a.count === 1 ? "action" : "actions"} · {eat(a.lastSeenAt)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </div>
      </div>

      <ActionDialog
        open={signOut}
        onClose={() => setSignOut(false)}
        danger
        title="Sign this account out everywhere"
        description="Every session ends now. The person can sign in again unless you also suspend the account."
        confirmLabel="Sign out everywhere"
        run={(reason) => apiClient.post("/api/admin/security/sessions/revoke-all", { userId, reason })}
        onDone={() => void load()}
      />
    </SecurityContext.Provider>
  );
}
