"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  Building2, CalendarHeart, DoorOpen, FileText, Globe2, HeartPulse, HousePlus, MapPinned, ShieldCheck, Trophy, Users, Wallet,
} from "lucide-react";
import WorkspaceFrame from "@/components/admin/WorkspaceFrame";
import type { SideSection } from "@/components/SideMenu";
import { DISTRIBUTION_SECTIONS } from "./distribution/sections";
import { EVENT_SECTIONS } from "./events/sections";

/**
 * Sales workspace: partners, teams and their money, as one self-contained
 * workspace like Disbursements and Expenses (see the pathname bypass in
 * (admin)/admin/layout.tsx), with its own sidebar and an exit back to admin.
 * Every API call underneath is still admin-only and audited.
 */

type Badge = "invites" | "review" | "risk" | "queries" | "visits" | "homes";
type NavItem = { href: string; label: string; icon: typeof Users; exact?: boolean; badge?: Badge; /** Pages of its own, folded under it. The first is the item itself. */ pages?: NavPage[] };
/** A page may have pages too: Strategic Programmes inside Event Management. */
type NavPage = { href: string; label: string; pages?: NavPage[] };
const NAV: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Partners",
    items: [
      { href: "/admin/sales/partners", label: "Sales partners", icon: Users, badge: "invites" },
      { href: "/admin/sales", label: "Conversion review", icon: ShieldCheck, exact: true },
      { href: "/admin/sales/assisted-listings", label: "Assisted listings", icon: Building2, badge: "queries" },
      { href: "/admin/sales/visit-requests", label: "Visit requests", icon: DoorOpen, badge: "visits" },
      { href: "/admin/sales/home-requests", label: "Homes to find", icon: HousePlus, badge: "homes" },
    ],
  },
  {
    title: "Teams",
    items: [
      { href: "/admin/sales/regions", label: "Regions", icon: MapPinned },
      { href: "/admin/sales/teams", label: "Team health", icon: HeartPulse, badge: "risk" },
      { href: "/admin/sales/leaderboard", label: "Leaderboard", icon: Trophy },
      { href: "/admin/sales/distribution", label: "Distribution", icon: Globe2, pages: DISTRIBUTION_SECTIONS },
      { href: "/admin/sales/events", label: "Event Management", icon: CalendarHeart, pages: EVENT_SECTIONS },
    ],
  },
  { title: "Money", items: [{ href: "/admin/sales/finance", label: "Finance", icon: Wallet, badge: "review" }] },
  { title: "Resources", items: [{ href: "/admin/sales/materials", label: "Learning materials", icon: FileText }] },
];
type Pulse = { invites: number | null; review: number | null; atRisk: number | null; queries: number | null; visits: number | null; homes: number | null };

/** What waits on a person, shown beside its page in the menu. Each figure fails quietly on its own. */
function usePulse(pathname: string): Pulse {
  const [pulse, setPulse] = useState<Pulse>({ invites: null, review: null, atRisk: null, queries: null, visits: null, homes: null });
  const load = useCallback(async () => {
    const get = async (url: string) => {
      try {
        const res = await fetch(url, { credentials: "include", cache: "no-store" });
        return res.ok ? res.json() : null;
      } catch {
        return null;
      }
    };
    const [invites, review, health, assisted, visits, homes] = await Promise.all([
      get("/api/admin/sales/team-invites?status=ACCEPTED"),
      get("/api/admin/sales/payouts?status=UNDER_REVIEW&pageSize=1"),
      get("/api/admin/sales/team-health"),
      get("/api/admin/sales/assisted-listings?status=PAUSED_OBJECTION&pageSize=1"),
      get("/api/admin/sales/visit-requests?status=NEW"),
      get("/api/admin/sales/home-requests"),
    ]);
    setPulse({
      invites: invites ? (invites.invites ?? []).length : null,
      review: review ? Number(review.total ?? 0) : null,
      atRisk: health ? Number(health.counts?.AT_RISK ?? 0) : null,
      queries: assisted ? Number(assisted.total ?? 0) : null,
      visits: visits ? Number(visits.counts?.NEW ?? 0) : null,
      homes: homes ? Number(homes.counts?.NEW ?? 0) + Number(homes.counts?.TELL ?? 0) : null,
    });
  }, []);
  useEffect(() => { void load(); }, [load, pathname]);
  return pulse;
}

export default function SalesWorkspaceLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const pulse = usePulse(pathname);
  const waiting: Record<Badge, number | null> = { invites: pulse.invites, review: pulse.review, risk: pulse.atRisk, queries: pulse.queries, visits: pulse.visits, homes: pulse.homes };
  const sections: SideSection[] = NAV.map((group) => ({
    title: group.title,
    rows: group.items.map(({ icon, badge, pages, ...item }) => ({
      ...item, Icon: icon, waiting: (badge && waiting[badge]) || undefined,
      pages: pages?.map((p) => ({ href: p.href, label: p.label, Icon: icon, pages: p.pages?.map((q) => ({ href: q.href, label: q.label, Icon: icon })) })),
    })),
  }));
  return <WorkspaceFrame name="Sales" note="Partners and payouts" root="/admin/sales" sections={sections} memory="admin-sales-sidebar-collapsed">{children}</WorkspaceFrame>;
}
