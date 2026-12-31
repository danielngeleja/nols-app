"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { CalendarCheck2, FileCheck2, Flag, Radar, Siren, Target } from "lucide-react";
import FinanceGrantPanel from "@/components/FinanceGrantPanel";
import WorkspaceFrame from "@/components/admin/WorkspaceFrame";
import type { SideSection } from "@/components/SideMenu";

/**
 * Goals and Route workspace (docs/GOALS_AND_ROUTE.md): NoLSAF's company goals,
 * computed from its own books, with monthly seals and the printed pack. A
 * self-contained shell like Sales and Expenses (see the pathname bypass in
 * (admin)/admin/layout.tsx), with its own sidebar and an exit back to admin.
 * Everything inside sits behind the finance verification grant.
 */

const NAV = (sealDue: boolean): SideSection[] => [
  {
    title: "Route",
    rows: [
      { href: "/admin/goals", label: "Route", Icon: Radar },
      { href: "/admin/goals/goals", label: "Goals", Icon: Target },
      { href: "/admin/goals/milestones", label: "Milestones", Icon: Flag },
      { href: "/admin/goals/signals", label: "Signals", Icon: Siren },
    ],
  },
  {
    title: "Record",
    rows: [
      { href: "/admin/goals/months", label: "Monthly packs", Icon: CalendarCheck2, say: sealDue ? "Seal" : undefined },
      { href: "/admin/goals/facts", label: "Declared facts", Icon: FileCheck2 },
    ],
  },
];
/** True when a month can be sealed now. Stays quiet while finance is locked. */
function useSealDue(pathname: string) {
  const [due, setDue] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/goals/months", { credentials: "include", cache: "no-store" });
      const next = res.ok ? (await res.json())?.next : null;
      setDue(Boolean(next && !next.blocker));
    } catch {
      /* a hint only */
    }
  }, []);
  useEffect(() => { void load(); }, [load, pathname]);
  useEffect(() => {
    window.addEventListener("finance-grant-granted", load);
    return () => window.removeEventListener("finance-grant-granted", load);
  }, [load]);
  return due;
}

export default function GoalsWorkspaceLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "";
  const sealDue = useSealDue(pathname);

  // The printed pack is a document, not a workspace page.
  if (pathname.startsWith("/admin/goals/pack/")) {
    return <><FinanceGrantPanel showTrigger={false} listenForRequired />{children}</>;
  }

  return <WorkspaceFrame name="Goals and Route" note="Facts from the books" root="/admin/goals" sections={NAV(sealDue)} memory="goals-sidebar-collapsed" look="plain">{children}</WorkspaceFrame>;
}
