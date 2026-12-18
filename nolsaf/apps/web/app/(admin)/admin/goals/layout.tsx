"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck2, ChevronsLeft, ChevronsRight, FileCheck2, Flag, KeyRound, LogOut, Menu, Radar, Siren, Target, X } from "lucide-react";
import FinanceGrantPanel from "@/components/FinanceGrantPanel";
import { monthName } from "./_ui";

/**
 * Goals and Route workspace (docs/GOALS_AND_ROUTE.md): NoLSAF's company goals,
 * computed from its own books, with monthly seals and the printed pack. A
 * self-contained shell like Sales and Expenses (see the pathname bypass in
 * (admin)/admin/layout.tsx), with its own sidebar and an exit back to admin.
 * Everything inside sits behind the finance verification grant.
 */

type NavItem = { href: string; label: string; icon: typeof Radar; exact?: boolean; badge?: "seal" };
const NAV: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Route",
    items: [
      { href: "/admin/goals", label: "Route", icon: Radar, exact: true },
      { href: "/admin/goals/goals", label: "Goals", icon: Target },
      { href: "/admin/goals/milestones", label: "Milestones", icon: Flag },
      { href: "/admin/goals/signals", label: "Signals", icon: Siren },
    ],
  },
  {
    title: "Record",
    items: [
      { href: "/admin/goals/months", label: "Months and packs", icon: CalendarCheck2, badge: "seal" },
      { href: "/admin/goals/facts", label: "Declared facts", icon: FileCheck2 },
    ],
  },
];
const ALL_ITEMS = NAV.flatMap((g) => g.items);
const isActive = (pathname: string, item: NavItem) => (item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`));

type Pulse = { locked: boolean; next: { month: string; blocker: string | null } | null; latest: string | null };

function usePulse(pathname: string): Pulse {
  const [pulse, setPulse] = useState<Pulse>({ locked: false, next: null, latest: null });
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/goals/months", { credentials: "include", cache: "no-store" });
      if (res.status === 403) return setPulse({ locked: true, next: null, latest: null });
      const json = res.ok ? await res.json() : null;
      setPulse({ locked: false, next: json?.next ?? null, latest: json?.seals?.[0]?.month ?? null });
    } catch {
      /* the card stays empty */
    }
  }, []);
  useEffect(() => { void load(); }, [load, pathname]);
  useEffect(() => {
    window.addEventListener("finance-grant-granted", load);
    return () => window.removeEventListener("finance-grant-granted", load);
  }, [load]);
  return pulse;
}

export default function GoalsWorkspaceLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "";
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pulse = usePulse(pathname);

  useEffect(() => {
    try { setCollapsed(localStorage.getItem("goals-sidebar-collapsed") === "1"); } catch { /* storage blocked */ }
  }, []);
  useEffect(() => setMobileOpen(false), [pathname]);

  // The printed pack is a document, not a workspace page.
  if (pathname.startsWith("/admin/goals/pack/")) {
    return <><FinanceGrantPanel showTrigger={false} listenForRequired />{children}</>;
  }

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current;
      try { localStorage.setItem("goals-sidebar-collapsed", next ? "1" : "0"); } catch { /* storage blocked */ }
      return next;
    });
  };
  const title = [...ALL_ITEMS].reverse().find((item) => isActive(pathname, item))?.label ?? "Route";
  const unlock = () => window.dispatchEvent(new CustomEvent("finance-grant-required"));
  const sealDue = Boolean(pulse.next && !pulse.next.blocker);

  const sidebar = (
    <aside className={`flex h-full min-h-0 flex-col overflow-hidden rounded-3xl border border-solid border-neutral-200 bg-white shadow-[0_18px_40px_-28px_rgba(11,36,32,0.45)] transition-[width] duration-200 ${collapsed ? "w-[4.75rem]" : "w-[17.5rem]"}`}>
      <div className={`flex items-center pb-3 pt-4 ${collapsed ? "flex-col gap-2 px-2" : "gap-3 px-4"}`}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-solid border-neutral-200 bg-white">
          <Image src="/assets/NoLS2025-04.png" alt="NoLSAF" width={40} height={40} className="h-9 w-9 scale-[1.9] object-contain" priority />
        </span>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[15px] font-bold tracking-tight text-neutral-900">Goals and Route</p>
            <p className="m-0 text-[11px] text-neutral-400">Facts only, from the books</p>
          </div>
        )}
        <button type="button" onClick={toggleCollapsed} className="hidden h-8 w-8 shrink-0 place-items-center rounded-lg border-0 bg-transparent text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 lg:grid" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
        </button>
      </div>

      {!collapsed && (
        <div className="mx-3 mb-2 overflow-hidden rounded-2xl bg-[#0b2420] px-3.5 py-3 text-white">
          <p className="m-0 text-[11px] font-semibold text-emerald-200/80">Record</p>
          {pulse.locked ? (
            <button type="button" onClick={unlock} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border-0 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/15">
              <KeyRound className="h-3.5 w-3.5" /> Unlock to see the route
            </button>
          ) : (
            <>
              <p className="m-0 mt-1.5 text-sm font-bold">{pulse.latest ? `Sealed to ${monthName(pulse.latest)}` : "No month sealed yet"}</p>
              <p className="m-0 mt-0.5 text-[11px] text-white/55">
                {pulse.next ? (sealDue ? `${monthName(pulse.next.month)} is ready to seal` : `Next: ${monthName(pulse.next.month)}`) : "..."}
              </p>
            </>
          )}
        </div>
      )}

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 py-2" aria-label="Goals workspace navigation">
        {NAV.map((group) => (
          <div key={group.title} className="mb-4 last:mb-0">
            {!collapsed ? <p className="m-0 mb-1 px-2.5 text-[11px] font-semibold text-neutral-400">{group.title}</p> : <span className="mx-auto mb-2 block h-px w-6 bg-neutral-200" aria-hidden />}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-10 items-center rounded-xl text-[13px] font-semibold no-underline transition hover:no-underline ${collapsed ? "justify-center px-2" : "gap-3 px-2.5"} ${active ? "bg-[#0b2420] text-white shadow-sm" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"}`}
                  >
                    <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-emerald-300" : "text-neutral-400"}`} />
                    {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                    {!collapsed && !active && item.badge === "seal" && sealDue ? <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">Seal due</span> : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="space-y-1.5 border-0 border-t border-solid border-neutral-100 p-3">
        <Link href="/admin/home" title={collapsed ? "Exit to Admin" : undefined} className={`flex min-h-10 items-center rounded-xl border border-solid border-neutral-200 text-[12px] font-semibold text-neutral-700 no-underline hover:border-neutral-300 hover:bg-neutral-50 hover:no-underline ${collapsed ? "justify-center" : "gap-3 px-2.5"}`}>
          <LogOut className="h-4 w-4 shrink-0 text-neutral-500" />{!collapsed && "Exit to Admin"}
        </Link>
      </div>
    </aside>
  );

  return (
    <div className="flex h-screen min-h-[36rem] min-w-0 overflow-hidden bg-[#f4f6f5]">
      <FinanceGrantPanel showTrigger={false} listenForRequired />
      <div className="hidden shrink-0 p-3 lg:block">{sidebar}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-[10000] lg:hidden">
          <button type="button" aria-label="Close goals navigation" className="absolute inset-0 border-0 bg-neutral-950/45 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <div className="relative h-full w-[18rem] p-3">
            {sidebar}
            <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close navigation" className="absolute right-6 top-6 flex h-9 w-9 items-center justify-center rounded-xl border-0 bg-neutral-100 text-neutral-600">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="mx-3 mt-3 shrink-0 rounded-2xl border border-solid border-neutral-200 bg-white">
          <div className="flex min-h-[3.75rem] items-center gap-3 px-3 sm:px-4">
            <button type="button" onClick={() => setMobileOpen(true)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-solid border-neutral-200 bg-white text-neutral-700 lg:hidden" aria-label="Open goals navigation">
              <Menu className="h-5 w-5" />
            </button>
            <p className="m-0 min-w-0 flex-1 truncate text-sm font-semibold text-neutral-500">
              Goals <span className="text-neutral-300">/</span> <span className="text-neutral-900">{title}</span>
            </p>
            <button type="button" onClick={unlock} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-solid border-emerald-200 bg-emerald-50 px-3.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100">
              <KeyRound className="h-3.5 w-3.5" /><span className="hidden sm:inline">Unlock finance</span><span className="sm:hidden">Unlock</span>
            </button>
            <Link href="/admin/home" className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-solid border-neutral-200 bg-white px-3.5 text-xs font-bold text-neutral-600 no-underline hover:bg-neutral-50 hover:text-neutral-900 hover:no-underline">
              <LogOut className="h-3.5 w-3.5" /><span className="hidden sm:inline">Exit</span>
            </Link>
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5">{children}</main>
      </div>
    </div>
  );
}
