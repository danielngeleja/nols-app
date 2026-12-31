"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  ArrowUpRight, Building2, CalendarDays, ClipboardCheck, FileText, Gauge, Handshake,
  RefreshCw, Send, Wallet,
} from "lucide-react";
import FinanceGrantPanel from "@/components/FinanceGrantPanel";
import WorkspaceFrame from "@/components/admin/WorkspaceFrame";
import type { SideSection } from "@/components/SideMenu";
import { PulseContext, pulseCounts, refreshEventHire, usePulseLoader, type Pulse } from "./eventAdmin";

/**
 * Event hire workspace: venues, date requests, bookings, deposits and
 * payouts as one self-contained workspace like Sales and Disbursements
 * (see the pathname bypass in (admin)/admin/layout.tsx), ordered the way an
 * event actually flows. Every API call underneath stays admin-only.
 */

type Badge = "venues" | "requests" | "payment";
type NavItem = { href: string; label: string; Icon: typeof Gauge; purpose: string; badge?: Badge };
const NAV: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Today",
    items: [
      { href: "/admin/event-hire", label: "Command centre", Icon: Gauge, purpose: "What needs a decision now, what is coming up and where the money stands." },
    ],
  },
  {
    title: "Pipeline",
    items: [
      { href: "/admin/event-hire/venues", label: "Venue approvals", Icon: Building2, badge: "venues", purpose: "Check the space, the owner's consent and the venue rules before it goes on sale." },
      { href: "/admin/event-hire/requests", label: "Date requests", Icon: Handshake, badge: "requests", purpose: "Client date requests: owner confirmation, partner assignment and independent callbacks." },
      { href: "/admin/event-hire/bookings", label: "Event bookings", Icon: FileText, badge: "payment", purpose: "Paid events from checkout to completion, cancellations and damage claims." },
      { href: "/admin/event-hire/availability", label: "Event calendar", Icon: CalendarDays, purpose: "Every venue's paid bookings, checkout holds and owner closures, month by month." },
    ],
  },
  {
    title: "Money",
    items: [
      { href: "/admin/event-hire/payments", label: "Collections", Icon: Wallet, purpose: "What clients paid and the refundable deposit NoLSAF holds for each event." },
      { href: "/admin/event-hire/settlements", label: "Payouts & refunds", Icon: Send, purpose: "Owner earnings, deposit refunds and damage awards: approve, then release through finance." },
      { href: "/admin/event-hire/reconciliation", label: "Revenue check", Icon: ClipboardCheck, purpose: "Event revenue compared with the ledger. Deposits are liabilities, never revenue." },
    ],
  },
];
const ALL = NAV.flatMap(g => g.items);
const isActive = (path: string, item: NavItem) => item.href === "/admin/event-hire" ? path === item.href : path === item.href || path.startsWith(`${item.href}/`);

function operatingState(p: Pulse): { text: string; tone: string } {
  if (!p.summary) return { text: p.loading ? "Checking status" : "Status unavailable", tone: "bg-neutral-300" };
  if (!p.summary.enabled) return { text: "Read only", tone: "bg-neutral-400" };
  if (!p.summary.paymentsEnabled) return { text: "Requests open, checkout off", tone: "bg-amber-400" };
  return { text: "Live: requests and checkout", tone: "bg-emerald-500" };
}

export default function EventHireShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/admin/event-hire";
  const pulse = usePulseLoader();
  const counts = pulseCounts(pulse);
  // The printable payment confirmation stands alone, without workspace chrome.
  if (/^\/admin\/event-hire\/payments\/.+/.test(pathname)) {
    return <PulseContext.Provider value={pulse}><FinanceGrantPanel showTrigger={false} listenForRequired />{children}</PulseContext.Provider>;
  }

  const page = [...ALL].reverse().find(i => isActive(pathname, i)) ?? ALL[0];
  const state = operatingState(pulse);

  const waiting: Record<Badge, number | null> = { venues: counts.venuesToReview, requests: counts.requestActions, payment: counts.paymentReview };
  const sections: SideSection[] = NAV.map(({ title, items }) => ({
    title,
    rows: [
      ...items.map(({ purpose: _purpose, badge, ...item }) => ({ ...item, waiting: (badge && waiting[badge]) || undefined })),
      ...(title === "Money" ? [{ href: "/admin/disbursements?source=EVENT_HIRE", label: "Disbursements", Icon: ArrowUpRight }] : []),
    ],
  }));

  return (
    <PulseContext.Provider value={pulse}>
      <WorkspaceFrame
        name="Event hire" note="Venues and bookings" root="/admin/event-hire" sections={sections} memory="admin-event-hire-sidebar-collapsed"
        tools={<>
          <span className="hidden items-center gap-1.5 rounded-md border border-solid border-neutral-200 bg-neutral-50 px-2.5 py-1 text-[11px] font-semibold text-neutral-600 md:inline-flex"><span className={`h-1.5 w-1.5 rounded-full ${state.tone}`} aria-hidden />{state.text}</span>
          <button type="button" onClick={refreshEventHire} disabled={pulse.loading} aria-label="Refresh event hire" title="Refresh" className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-solid border-neutral-200 bg-white p-0 text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${pulse.loading ? "animate-spin" : ""}`} /></button>
        </>}
      >
        <div className="mb-3 flex min-w-0 flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <h1 className="m-0 text-[18px] font-bold tracking-[-0.01em] text-neutral-900">{page.label}</h1>
            <p className="m-0 mt-0.5 max-w-3xl text-[12.5px] text-neutral-500">{page.purpose}</p>
          </div>
          <p className="m-0 text-[11px] text-neutral-400">East Africa Time · TZS</p>
        </div>
        {pulse.error && <p role="alert" className="m-0 mb-4 rounded-md border border-solid border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{pulse.error}</p>}
        {children}
      </WorkspaceFrame>
    </PulseContext.Provider>
  );
}
