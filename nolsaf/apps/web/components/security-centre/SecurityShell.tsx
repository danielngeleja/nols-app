"use client";

import { type ReactNode, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, ChevronsLeft, ChevronsRight, Gauge, Globe, KeyRound, Landmark, LogOut, Menu, RefreshCw, ScrollText, ShieldAlert, SlidersHorizontal, UserX, Users, X } from "lucide-react";
import FinanceGrantPanel from "@/components/FinanceGrantPanel";
import { SecurityContext, refreshSecurity, useSecurityPulse, type Severity } from "./securityApi";

/**
 * Security Centre workspace (docs/SECURITY_CENTRE_SPEC.md, section 6): its own
 * sidebar and chrome, like Sales and Event hire (pathname bypass in
 * (admin)/admin/layout.tsx). The server decides who may read and act.
 */
type NavItem = { href: string; label: string; icon: typeof Activity; purpose: string; badge?: boolean };
const NAV: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Respond",
    items: [
      { href: "/admin/security", label: "Incidents", icon: ShieldAlert, badge: true, purpose: "What needs a human now, by severity then age. Open one to see its evidence and respond." },
      { href: "/admin/security/accounts", label: "Accounts at risk", icon: UserX, purpose: "Locked sign-ins, targeted accounts and takeover windows. Unlock, sign out or look closer." },
      { href: "/admin/security/sessions", label: "Sessions", icon: Users, purpose: "Look up one account: sessions, sign-in history, controls and incidents. Sign out, force a reset, reset second factors, hold payouts." },
      { href: "/admin/security/money", label: "Money safety", icon: Landmark, purpose: "Payout holds, who placed them, and payout destinations changed this week. Releasing a hold needs your finance code." },
    ],
  },
  {
    title: "Defend",
    items: [
      { href: "/admin/security/privileged", label: "Privileged access", icon: KeyRound, purpose: "Is every admin safe? Passkeys and backups, last sign-in, open sessions, dormant accounts and recovery." },
      { href: "/admin/security/network", label: "Network", icon: Globe, purpose: "Addresses blocked for a while and text-message codes paused. Permanent rules stay on the IP allowlist page." },
    ],
  },
  {
    title: "Configure",
    items: [
      { href: "/admin/security/rules", label: "Rules and tripwires", icon: SlidersHorizontal, purpose: "Which rules run, in which mode and at which thresholds, with 30 days of incidents to tune them. Decoys nobody real ever touches." },
      { href: "/admin/security/posture", label: "Posture", icon: Gauge, purpose: "Is every control on, the same way, on every live server? Each failed line says what to set." },
      { href: "/admin/security/audit", label: "Audit integrity", icon: ScrollText, purpose: "Proof the audit log was not changed: hash chains, the hourly outside anchor, and AWS and GitHub doors." },
    ],
  },
];
const ALL = NAV.flatMap((g) => g.items);
const isActive = (path: string, item: NavItem) => (item.href === "/admin/security" ? path === item.href : path === item.href || path.startsWith(`${item.href}/`));

const SEV_DOT: Record<Severity, string> = { P1: "bg-rose-500", P2: "bg-amber-400", P3: "bg-neutral-400" };

export default function SecurityShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/admin/security";
  const pulse = useSecurityPulse();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("admin-security-sidebar-collapsed") === "1");
    } catch {
      /* storage blocked */
    }
  }, []);
  useEffect(() => setMobileOpen(false), [pathname]);

  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem("admin-security-sidebar-collapsed", c ? "0" : "1");
      } catch {
        /* storage blocked */
      }
      return !c;
    });
  const page = [...ALL].reverse().find((i) => isActive(pathname, i)) ?? ALL[0];
  const openTotal = pulse.open ? pulse.open.P1 + pulse.open.P2 + pulse.open.P3 : null;

  const sidebar = (
    <aside className={`flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-solid border-[#12342f] bg-[#0b2420] text-white transition-[width] duration-200 ${collapsed ? "w-[4.25rem]" : "w-[16rem]"}`}>
      <div className={`flex min-h-[4rem] shrink-0 items-center border-0 border-b border-solid border-white/10 ${collapsed ? "flex-col justify-center gap-2 px-2 py-3" : "gap-3 px-3.5"}`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white">
          <Image src="/assets/NoLS2025-04.png" alt="NoLSAF" width={40} height={40} className="h-8 w-8 scale-[1.9] object-contain" priority />
        </span>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[14px] font-bold leading-tight">Security Centre</p>
            <p className="m-0 mt-0.5 truncate text-[11px] text-white/45">Detect, respond, record</p>
          </div>
        )}
        <button type="button" onClick={toggle} className="hidden h-8 w-8 shrink-0 place-items-center rounded-md border-0 bg-transparent text-white/50 hover:bg-white/[0.06] hover:text-white lg:grid" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
        </button>
      </div>

      {!collapsed && pulse.open && (
        <div className="mx-2.5 mt-3 grid grid-cols-3 gap-1">
          {(["P1", "P2", "P3"] as Severity[]).map((s) => (
            <Link key={s} href={`/admin/security?severity=${s}`} className="flex flex-col items-center rounded-md bg-white/[0.06] py-2 text-white no-underline hover:bg-white/[0.1] hover:no-underline">
              <span className={`text-[18px] font-bold tabular-nums leading-none ${pulse.open![s] ? "text-white" : "text-white/35"}`}>{pulse.open![s]}</span>
              <span className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-white/55"><span className={`h-1.5 w-1.5 rounded-full ${SEV_DOT[s]}`} aria-hidden />{s} open</span>
            </Link>
          ))}
        </div>
      )}

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-3" aria-label="Security Centre navigation">
        {NAV.map((group, gi) => (
          <div key={group.title} className="mb-3 last:mb-0">
            {!collapsed ? (
              <p className="m-0 mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">{group.title}</p>
            ) : gi > 0 ? (
              <div className="mx-auto mb-2 h-px w-6 bg-white/10" aria-hidden />
            ) : null}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item);
                const Icon = item.icon;
                const badge = item.badge && openTotal ? openTotal : null;
                return (
                  <Link key={item.href} href={item.href} title={collapsed ? item.label : undefined} aria-current={active ? "page" : undefined}
                    className={`group relative flex h-9 items-center rounded-md text-[13px] font-medium no-underline transition-colors hover:no-underline ${collapsed ? "justify-center px-2" : "gap-2.5 px-2.5"} ${active ? "bg-white/[0.09] text-white" : "text-white/60 hover:bg-white/[0.05] hover:text-white"}`}>
                    {active ? <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r bg-emerald-400" aria-hidden /> : null}
                    <Icon className={`h-4 w-4 shrink-0 ${active ? "text-emerald-300" : "text-white/55 group-hover:text-white/85"}`} />
                    {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                    {badge ? (
                      collapsed ? <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-400" aria-hidden /> : <span className="grid min-w-[1.35rem] place-items-center rounded bg-amber-400 px-1.5 text-[11px] font-bold leading-5 text-emerald-950">{badge}</span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 space-y-1.5 border-0 border-t border-solid border-white/10 p-2">
        <Link href="/admin/home" title={collapsed ? "Exit to Admin" : undefined} className={`flex h-9 items-center rounded-md border border-solid border-white/10 bg-white/[0.04] text-[12px] font-semibold text-white/80 no-underline hover:bg-white/[0.08] hover:text-white hover:no-underline ${collapsed ? "justify-center" : "gap-2.5 px-2.5"}`}>
          <LogOut className="h-4 w-4 shrink-0" />{!collapsed && "Exit to Admin"}
        </Link>
      </div>
    </aside>
  );

  const actState = pulse.access
    ? pulse.access.canAct
      ? { text: "Actions open", tone: "bg-emerald-500" }
      : { text: "Read only: sign in with passkey to act", tone: "bg-amber-400" }
    : null;

  return (
    <SecurityContext.Provider value={pulse}>
      {/* Asks for the finance code when releasing a payout hold. */}
      <FinanceGrantPanel showTrigger={false} listenForRequired />
      <div id="admin-security-workspace" className="admin-soft-ui flex h-screen min-h-[36rem] min-w-0 overflow-hidden bg-neutral-100">
        <style>{`#admin-security-workspace, #admin-security-workspace * { box-sizing: border-box; }`}</style>
        <div className="hidden shrink-0 p-3 lg:block">{sidebar}</div>

        {mobileOpen && (
          <div className="fixed inset-0 z-[10000] lg:hidden">
            <button type="button" aria-label="Close Security Centre navigation" className="absolute inset-0 border-0 bg-neutral-950/45" onClick={() => setMobileOpen(false)} />
            <div className="relative h-full w-[17rem] p-3">
              {sidebar}
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close navigation" className="absolute right-6 top-6 grid h-8 w-8 place-items-center rounded-md border-0 bg-white/10 text-white"><X className="h-4 w-4" /></button>
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="mx-3 mt-3 shrink-0 rounded-lg border border-solid border-neutral-200 bg-white">
            <div className="flex min-h-[3.5rem] items-center gap-2 px-3 sm:gap-3 sm:px-4">
              <button type="button" onClick={() => setMobileOpen(true)} className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-700 lg:hidden" aria-label="Open Security Centre navigation"><Menu className="h-5 w-5" /></button>
              <p className="m-0 min-w-0 flex-1 truncate text-sm font-semibold text-neutral-500">
                Security Centre <span className="text-neutral-300">/</span> <span className="text-neutral-900">{page.label}</span>
              </p>
              {actState && (
                <span className="hidden items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-neutral-50 px-2.5 py-1 text-[11px] font-semibold text-neutral-600 md:inline-flex"><span className={`h-1.5 w-1.5 rounded-full ${actState.tone}`} aria-hidden />{actState.text}</span>
              )}
              <button type="button" onClick={refreshSecurity} disabled={pulse.loading} aria-label="Refresh" title="Refresh" className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900 disabled:opacity-60">
                <RefreshCw className={`h-4 w-4 ${pulse.loading ? "animate-spin" : ""}`} />
              </button>
              <Link href="/admin/home" className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md border border-solid border-neutral-200 bg-white px-3 text-xs font-bold text-neutral-600 no-underline hover:bg-neutral-50 hover:text-neutral-900 hover:no-underline">
                <LogOut className="h-3.5 w-3.5" /><span className="hidden sm:inline">Exit</span>
              </Link>
            </div>
          </header>

          <main className="admin-workspace min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5">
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
          </main>
        </div>
      </div>
    </SecurityContext.Provider>
  );
}
