"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Activity, Gauge, Globe, KeyRound, Landmark, RefreshCw, ScrollText, ShieldAlert, SlidersHorizontal, UserX, Users } from "lucide-react";
import WorkspaceFrame from "@/components/admin/WorkspaceFrame";
import type { SideSection } from "@/components/SideMenu";
import Urgency from "./Urgency";
import { SecurityContext, refreshSecurity, useSecurityPulse } from "./securityApi";

/**
 * Security Centre workspace (docs/SECURITY_CENTRE_SPEC.md, section 6): its own
 * sidebar and chrome, like Sales and Event hire (pathname bypass in
 * (admin)/admin/layout.tsx). The server decides who may read and act.
 */
type NavItem = { href: string; label: string; Icon: typeof Activity; purpose: string };
const NAV: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Respond",
    items: [
      { href: "/admin/security", label: "Incidents", Icon: ShieldAlert, purpose: "What needs a human now, by severity then age. Open one to see its evidence and respond." },
      { href: "/admin/security/accounts", label: "Accounts at risk", Icon: UserX, purpose: "Locked sign-ins, targeted accounts and takeover windows. Unlock, sign out or look closer." },
      { href: "/admin/security/sessions", label: "Sessions", Icon: Users, purpose: "Look up one account: sessions, sign-in history, controls and incidents. Sign out, force a reset, reset second factors, hold payouts." },
      { href: "/admin/security/money", label: "Money safety", Icon: Landmark, purpose: "Payout holds, who placed them, and payout destinations changed this week. Releasing a hold needs your finance code." },
    ],
  },
  {
    title: "Defend",
    items: [
      { href: "/admin/security/privileged", label: "Privileged access", Icon: KeyRound, purpose: "Is every admin safe? Passkeys and backups, last sign-in, open sessions, dormant accounts and recovery." },
      { href: "/admin/security/network", label: "Network", Icon: Globe, purpose: "Addresses blocked for a while and text-message codes paused. Permanent rules stay on the IP allowlist page." },
    ],
  },
  {
    title: "Configure",
    items: [
      { href: "/admin/security/rules", label: "Rules and tripwires", Icon: SlidersHorizontal, purpose: "Which rules run, in which mode and at which thresholds, with 30 days of incidents to tune them. Decoys nobody real ever touches." },
      { href: "/admin/security/posture", label: "Posture", Icon: Gauge, purpose: "Is every control on, the same way, on every live server? Each failed line says what to set." },
      { href: "/admin/security/audit", label: "Audit integrity", Icon: ScrollText, purpose: "Proof the audit log was not changed: hash chains, the hourly outside anchor, and AWS and GitHub doors." },
    ],
  },
];
const ALL = NAV.flatMap((g) => g.items);
const isActive = (path: string, item: NavItem) => (item.href === "/admin/security" ? path === item.href : path === item.href || path.startsWith(`${item.href}/`));

export default function SecurityShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/admin/security";
  const pulse = useSecurityPulse();
  const page = [...ALL].reverse().find((i) => isActive(pathname, i)) ?? ALL[0];

  const sections: SideSection[] = NAV.map(({ title, items }) => ({ title, rows: items.map(({ purpose: _purpose, ...item }) => item) }));
  const actState = pulse.access
    ? pulse.access.canAct
      ? { text: "Actions open", tone: "bg-emerald-500" }
      : { text: "Read only: sign in with passkey to act", tone: "bg-amber-400" }
    : null;

  return (
    <SecurityContext.Provider value={pulse}>
      <WorkspaceFrame
        name="Security Centre" note="Detect and respond" root="/admin/security" sections={sections} memory="admin-security-sidebar-collapsed" unlock={false} top={pulse.open ? <Urgency open={pulse.open} /> : null}
        tools={<>
          {actState && <span className="hidden items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-neutral-50 px-2.5 py-1 text-[11px] font-semibold text-neutral-600 md:inline-flex"><span className={`h-1.5 w-1.5 rounded-full ${actState.tone}`} aria-hidden />{actState.text}</span>}
          <button type="button" onClick={refreshSecurity} disabled={pulse.loading} aria-label="Refresh" title="Refresh" className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-solid border-neutral-200 bg-white p-0 text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${pulse.loading ? "animate-spin" : ""}`} /></button>
        </>}
      >
        <div className="mb-3 flex min-w-0 flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <h1 className="m-0 text-[18px] font-bold tracking-[-0.01em] text-neutral-900">{page.label}</h1>
            <p className="m-0 mt-0.5 max-w-3xl text-[12.5px] text-neutral-500">{page.purpose}</p>
          </div>
          <p className="m-0 text-[11px] text-neutral-400">East Africa Time</p>
        </div>
        {/* With a single admin there is no one else this could let in. */}
        {pulse.access?.interimAccess && (pulse.access.activeAdmins ?? 2) > 1 && (
          <p className="m-0 mb-3 rounded-md border border-solid border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
            Interim access: PRIVILEGED_ADMIN_IDS is not set, so any admin signed in with a passkey can use this workspace.
          </p>
        )}
        {pulse.denied ? (
          <div className="rounded-lg border border-solid border-neutral-200 bg-white px-6 py-10 text-center">
            <p className="m-0 text-[15px] font-semibold text-neutral-900">The Security Centre needs a privileged admin signed in with a passkey</p>
            <p className="m-0 mt-1 text-[12.5px] text-neutral-500">Sign out, sign in again with your passkey, then open this page.</p>
          </div>
        ) : (
          <>
            {pulse.error && <p role="alert" className="m-0 mb-4 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{pulse.error}</p>}
            {children}
          </>
        )}
      </WorkspaceFrame>
    </SecurityContext.Provider>
  );
}
