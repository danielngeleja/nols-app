"use client";

import { whileVisible } from "@/lib/whileVisible";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { BarChart3, Layers, LayoutDashboard, RotateCcw, ShieldAlert, Timer } from "lucide-react";
import WorkspaceFrame from "@/components/admin/WorkspaceFrame";
import type { SideSection } from "@/components/SideMenu";
import apiClient from "@/lib/apiClient";

type Pulse = { approve: number | null; stuck: number | null; review: number | null; release: number | null };
type NavItem = { href: string; label: string; Icon: typeof Layers; badge?: keyof Pulse };

const NAV: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Pay out",
    items: [
      { href: "/admin/disbursements", label: "Queue", Icon: LayoutDashboard, badge: "approve" },
      { href: "/admin/disbursements/batches", label: "Batches", Icon: Layers, badge: "release" },
      { href: "/admin/disbursements/owner-payouts", label: "Owner payouts", Icon: Timer },
    ],
  },
  {
    title: "Check",
    items: [
      { href: "/admin/disbursements/security-review", label: "Security review", Icon: ShieldAlert, badge: "review" },
      { href: "/admin/disbursements/recoveries", label: "Recoveries", Icon: RotateCcw },
    ],
  },
  {
    title: "Report",
    items: [
      { href: "/admin/disbursements/reports", label: "Reports", Icon: BarChart3 },
    ],
  },
];
/**
 * Disbursement workspace: the payout pipeline after approval. The number beside
 * a page is what needs a person there now.
 */
export default function DisbursementWorkspaceLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [pulse, setPulse] = useState<Pulse>({ approve: null, stuck: null, review: null, release: null });

  // What needs a person right now. Three light reads, refreshed every minute
  // and on every page change; a failed read shows no number.
  const loadPulse = useCallback(async () => {
    const [queue, review, drafts] = await Promise.allSettled([
      apiClient.get("/api/admin/disbursements", { params: { pageSize: 1 } }),
      apiClient.get("/api/admin/disbursements/security-review"),
      apiClient.get("/api/admin/disbursements/batches", { params: { status: "DRAFT" } }),
    ]);
    setPulse({
      approve: queue.status === "fulfilled" ? Number(queue.value.data?.stats?.adminToApprove ?? 0) : null,
      stuck: queue.status === "fulfilled" ? Number(queue.value.data?.stats?.stuck ?? 0) : null,
      review: review.status === "fulfilled" ? (review.value.data?.disbursements?.length ?? 0) : null,
      release: drafts.status === "fulfilled"
        ? (drafts.value.data?.batches ?? []).filter((batch: { mode?: string }) => batch.mode !== "AUTO").length
        : null,
    });
  }, []);
  useEffect(() => {
    void loadPulse();
    return whileVisible(loadPulse, 60_000);
  }, [loadPulse, pathname]);

  const sections: SideSection[] = NAV.map((group) => ({
    title: group.title,
    // A payout with no result yet is worked from the queue too.
    rows: group.items.map(({ badge, ...item }) => ({ ...item, waiting: (badge ? pulse[badge] ?? 0 : 0) + (badge === "approve" ? pulse.stuck ?? 0 : 0) || undefined })),
  }));

  return <WorkspaceFrame name="Disbursements" note="Release and reconcile" root="/admin/disbursements" sections={sections} memory="disbursement-sidebar-collapsed" look="boxed">{children}</WorkspaceFrame>;
}
