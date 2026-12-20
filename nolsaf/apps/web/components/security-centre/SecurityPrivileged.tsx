"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, LogOut, ShieldAlert } from "lucide-react";
import apiClient from "@/lib/apiClient";
import { Empty, ErrorNote, Loading, Panel, btn } from "@/components/events/admin/ui";
import ActionDialog from "./ActionDialog";
import { ago, apiError, eat, useOnSecurityRefresh } from "./securityApi";

type Admin = {
  userId: number;
  name: string;
  email: string | null;
  privileged: boolean;
  active: boolean;
  passkeys: number;
  newestPasskeyAt: string | null;
  backupReady: boolean;
  authenticatorApp: boolean;
  lastSignInAt: string | null;
  lastSignInIp: string | null;
  openSessions: number;
  dormant: boolean;
  recovery: { approvedBy: number; expiresAt: string } | null;
};
type Data = { admins: Admin[]; policy: { privilegedCount: number; interim: boolean; dormantDays: number }; you: { userId: number; privileged: boolean } };

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-500" : "bg-rose-500"}`} aria-hidden />
      {children}
    </span>
  );
}

export default function SecurityPrivileged() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: "recovery" | "signout"; admin: Admin } | null>(null);
  const [verified, setVerified] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await apiClient.get("/api/admin/security/privileged");
      setData(r.data);
    } catch (err) {
      setError(apiError(err, "Admin access could not load."));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useOnSecurityRefresh(load);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading>Loading admins</Loading>;

  const { policy, you } = data;
  const twoPerson = policy.privilegedCount >= 2;

  return (
    <div className="space-y-3">
      <div className={`flex items-start gap-3 rounded-lg border border-solid px-4 py-3 ${twoPerson ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"}`}>
        <ShieldAlert className={`mt-0.5 h-5 w-5 shrink-0 ${twoPerson ? "text-emerald-700" : "text-amber-700"}`} aria-hidden />
        <div className="min-w-0 text-[12.5px] leading-5">
          <p className="m-0 font-semibold text-neutral-900">
            {twoPerson ? `${policy.privilegedCount} privileged admins: recovery and high-value approvals need two people` : "Two-person control is not on yet"}
          </p>
          <p className="m-0 text-neutral-700">
            {twoPerson
              ? "An admin who loses their passkeys is recovered by another privileged admin from this screen."
              : "Set PRIVILEGED_ADMIN_IDS to at least two admin ids. Until then any passkey admin can use this Centre and no one can approve an admin recovery."}
          </p>
        </div>
      </div>

      <Panel title="Admins" hint={`Two passkeys means a lost phone is not a lockout. Dormant: no sign-in for ${policy.dormantDays} days.`} flush>
        {!data.admins.length ? (
          <Empty icon={<KeyRound className="h-5 w-5" />} title="No admin accounts" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] border-collapse text-left text-[12.5px]">
              <thead className="bg-neutral-50 text-[11px] text-neutral-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Admin</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Second factors</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">Last sign-in</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 text-right font-semibold">Sessions</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2 font-semibold">State</th>
                  <th className="border-0 border-l border-solid border-neutral-200 px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {data.admins.map((a) => {
                  const self = a.userId === you.userId;
                  const canRecover = you.privileged && a.privileged && !self && a.active;
                  return (
                    <tr key={a.userId} className="border-0 border-t border-solid border-neutral-100 align-top">
                      <td className="px-3 py-2.5">
                        <p className="m-0 font-semibold text-neutral-900">{a.name}{self && <span className="ml-1.5 font-normal text-neutral-400">(you)</span>}</p>
                        <p className="m-0 font-mono text-[11px] text-neutral-500">{a.email ?? "no email"}</p>
                        {a.privileged && <span className="mt-1 inline-block rounded bg-[#02665e] px-1.5 py-0.5 text-[10px] font-bold text-white">Privileged</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          <Check ok={a.passkeys > 0}>{a.passkeys} passkey{a.passkeys === 1 ? "" : "s"}</Check>
                          <Check ok={a.backupReady}>{a.backupReady ? "Backup ready" : "No backup"}</Check>
                          {a.authenticatorApp && <Check ok>Authenticator app</Check>}
                        </div>
                        {a.newestPasskeyAt && <p className="m-0 mt-1 text-[11px] text-neutral-400">Newest passkey {eat(a.newestPasskeyAt)}</p>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <p className="m-0 text-neutral-800" title={a.lastSignInAt ? eat(a.lastSignInAt) : undefined}>{ago(a.lastSignInAt)}</p>
                        <p className="m-0 font-mono text-[11px] text-neutral-500">{a.lastSignInIp ?? ""}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{a.openSessions}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          {!a.active && <Check ok={false}>Disabled</Check>}
                          {a.dormant && a.active && <Check ok={false}>Dormant</Check>}
                          {a.recovery && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">Recovery link out until {eat(a.recovery.expiresAt)}</span>}
                          {a.active && !a.dormant && !a.recovery && <Check ok>Active</Check>}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {!self && a.openSessions > 0 && <button type="button" className={btn} onClick={() => setDialog({ kind: "signout", admin: a })}><LogOut className="h-4 w-4" />Sign out</button>}
                          {canRecover && (
                            <button type="button" className={btn} onClick={() => { setVerified(false); setDialog({ kind: "recovery", admin: a }); }}>
                              <KeyRound className="h-4 w-4" />Approve recovery
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <ActionDialog
        open={dialog?.kind === "recovery"}
        onClose={() => setDialog(null)}
        danger
        title={`Approve recovery for ${dialog?.admin.name ?? ""}`}
        description="A password reset link, valid for 10 minutes, goes to this admin's verified email. Their sessions end when they use it, and they then add new passkeys. Approve only after you have confirmed it is really them, by phone or in person, never from a message alone."
        confirmLabel="Approve recovery"
        run={(reason) => {
          if (!verified) return Promise.reject({ response: { data: { error: "Confirm you verified who is asking before approving." } } });
          return apiClient.post("/api/admin/security/privileged/recovery", { userId: dialog!.admin.userId, identityVerified: true, reason });
        }}
        onDone={() => void load()}
      >
        <label className="mb-3 flex items-start gap-2 rounded-md border border-solid border-neutral-200 bg-neutral-50 px-3 py-2 text-[12.5px] text-neutral-800">
          <input type="checkbox" className="mt-0.5" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
          I confirmed it is really this admin asking, outside the app.
        </label>
      </ActionDialog>

      <ActionDialog
        open={dialog?.kind === "signout"}
        onClose={() => setDialog(null)}
        danger
        title={`Sign ${dialog?.admin.name ?? ""} out everywhere`}
        description="Every session of this admin ends now. They sign in again with their passkey."
        confirmLabel="Sign out everywhere"
        run={(reason) => apiClient.post("/api/admin/security/sessions/revoke-all", { userId: dialog!.admin.userId, reason })}
        onDone={() => void load()}
      />
    </div>
  );
}
