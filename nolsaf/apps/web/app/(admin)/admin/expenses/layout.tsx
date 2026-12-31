"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { BookOpenText, CalendarCheck2, Handshake, LayoutDashboard, SlidersHorizontal, TrendingUp, Users } from "lucide-react";
import WorkspaceFrame from "@/components/admin/WorkspaceFrame";
import type { SideSection } from "@/components/SideMenu";

/**
 * Expenses workspace: NoLSAF's own operating costs, from the ledger to
 * payroll. A self-contained shell like Disbursements (see the pathname bypass
 * in (admin)/admin/layout.tsx) with its own sidebar and an exit back to the
 * admin panel. Everything inside sits behind the finance verification grant.
 */

type NavItem = { href: string; label: string; Icon: typeof LayoutDashboard; badge?: "people" | "run" };
const NAV: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Workspace",
    items: [
      { href: "/admin/expenses", label: "Overview", Icon: LayoutDashboard },
      { href: "/admin/expenses/ledger", label: "Ledger", Icon: BookOpenText },
    ],
  },
  {
    title: "Payroll",
    items: [
      { href: "/admin/expenses/payroll/employees", label: "Employees", Icon: Users, badge: "people" },
      { href: "/admin/expenses/payroll/runs", label: "Pay runs", Icon: CalendarCheck2, badge: "run" },
    ],
  },
  {
    title: "Commissioned",
    items: [{ href: "/admin/expenses/payroll/partners", label: "Sales partners", Icon: Handshake }],
  },
  {
    title: "More",
    items: [
      { href: "/admin/expenses/settings", label: "Rates and settings", Icon: SlidersHorizontal },
      { href: "/admin/finance", label: "Margin on revenue", Icon: TrendingUp },
    ],
  },
];
type Pulse = { people: number | null; run: string | null; overdue: number } | null;
const RUN: Record<string, string> = { DRAFT: "Draft", APPROVED: "Approved", PAID: "Paid" };

/** What the menu says beside Employees and Pay runs. Null until finance is unlocked; it never asks for the code itself. */
function usePulse(pathname: string): Pulse {
  const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).slice(0, 7);
  const [pulse, setPulse] = useState<Pulse>(null);
  const load = useCallback(async () => {
    const get = async (path: string) => {
      const res = await fetch(`/api/admin/finance/payroll/${path}`, { credentials: "include", cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    };
    try {
      const [people, runs, statutory] = await Promise.all([get("employees?status=ACTIVE"), get("runs"), get("remittances/open").catch(() => null)]);
      const run = (runs.items ?? []).find((r: { periodMonth: string; status: string }) => r.periodMonth === month && r.status !== "CANCELLED");
      setPulse({ people: (people.counts?.ACTIVE ?? 0) + (people.counts?.ON_LEAVE ?? 0), run: run?.status ?? null, overdue: Number(statutory?.overdue) || 0 });
    } catch {
      setPulse(null);
    }
  }, [month]);
  useEffect(() => { void load(); }, [load, pathname]);
  useEffect(() => {
    window.addEventListener("finance-grant-granted", load);
    return () => window.removeEventListener("finance-grant-granted", load);
  }, [load]);
  return pulse;
}

export default function ExpensesWorkspaceLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const pulse = usePulse(pathname);
  // Statutory payments past their due date come before the state of this month's run.
  const run = !pulse ? null : pulse.overdue ? { say: `${pulse.overdue} overdue` } : { say: pulse.run ? RUN[pulse.run] ?? pulse.run : "To do", calm: pulse.run === "PAID" || pulse.run === "APPROVED" };
  const sections: SideSection[] = NAV.map((group) => ({
    title: group.title,
    rows: group.items.map(({ badge, ...item }) => ({ ...item, ...(badge === "run" ? run : badge === "people" && pulse?.people ? { waiting: pulse.people, calm: true } : null) })),
  }));

  return <WorkspaceFrame name="Expenses" note="Costs and payroll" root="/admin/expenses" sections={sections} memory="expenses-sidebar-collapsed" look="plain">{children}</WorkspaceFrame>;
}
