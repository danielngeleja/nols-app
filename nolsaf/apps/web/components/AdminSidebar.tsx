"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import React from "react";
import { Home, LayoutDashboard, Users, Truck, Building2, Calendar, FileText, Wallet, Settings, ChevronRight, ShieldCheck, Receipt, ListFilter, Award, Megaphone, Trophy, Bell, BarChart3, Activity, Eye, Briefcase, MessageSquare, Ban, Bot, Gift, KeyRound, Play, Calculator, AlertTriangle, TrendingUp, Coins, MapPin, Hotel, Send, Handshake, BadgeCheck, Smartphone, ClipboardCheck, MessageCircleQuestion, CalendarRange, PartyPopper, Target } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import apiClient from "@/lib/apiClient";
import { useAdminNavCounts } from "@/lib/useAdminNavCounts";
import styles from "./admin-menu.module.css";

/**
 * Twiga conversations waiting on a person. Refreshed when a visitor hands off
 * or writes again (socket relay), when the Twiga page closes one out, and once
 * a minute as a fallback if the socket is down.
 */
function useTwigaQueueCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const load = async (event?: Event) => {
      // Read receipts do not change the queue size.
      if ((event as CustomEvent<{ kind?: string }> | undefined)?.detail?.kind === "seen") return;
      try {
        const res = await apiClient.get<{ success: boolean; count: number }>("/api/admin/chatbot/follow-up-count");
        if (!cancelled && res.data?.success) setCount(Number(res.data.count) || 0);
      } catch {
        // A badge is a hint; keep the last known value.
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    window.addEventListener("nols:twiga-activity", load);
    window.addEventListener("nols:twiga-queue-change", load);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("nols:twiga-activity", load);
      window.removeEventListener("nols:twiga-queue-change", load);
    };
  }, []);
  return count;
}

type Item = {
  href: string;
  label: string;
  Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  /** Other pages this row stands for, e.g. the tabs of one workspace. */
  also?: string[];
};

const adminDetails: Item[] = [
  { href: "/admin", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/admin/owners", label: "Owners", Icon: Building2 },
  { href: "/admin/bookings", label: "Bookings", Icon: Calendar },
  { href: "/admin/bookings/code-requests", label: "Guest codes", Icon: KeyRound },
  { href: "/admin/properties/previews", label: "Previews", Icon: Eye },
  { href: "/admin/payments", label: "Payments", Icon: Wallet },
];

/**
 * Event hire is a self-contained workspace (own sidebar, see
 * components/events/admin/EventHireShell.tsx). The sidebar shows one entry;
 * this list only feeds the header's jump search, with the workspace's names.
 */
const eventHireDetails: Item[] = [
  { href: "/admin/event-hire", label: "Command centre", Icon: LayoutDashboard },
  { href: "/admin/event-hire/venues", label: "Venue approvals", Icon: Building2 },
  { href: "/admin/event-hire/requests", label: "Date requests", Icon: Handshake },
  { href: "/admin/event-hire/bookings", label: "Event bookings", Icon: Calendar },
  { href: "/admin/event-hire/availability", label: "Event calendar", Icon: CalendarRange },
  { href: "/admin/event-hire/payments", label: "Collections & deposits", Icon: Wallet },
  { href: "/admin/event-hire/settlements", label: "Payouts & refunds", Icon: ShieldCheck },
  { href: "/admin/event-hire/reconciliation", label: "Revenue check", Icon: ClipboardCheck },
];

/** Long stays are their own program (like Group Stay and No4P Agents), not part of Owners. */
const longStayDetails: Item[] = [
  { href: "/admin/long-stay", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/admin/long-stay/requests", label: "Partner requests", Icon: Handshake },
  { href: "/admin/long-stay/addons", label: "Monthly add-ons", Icon: CalendarRange },
  { href: "/admin/long-stay/tenancies", label: "Tenancies", Icon: Home },
  { href: "/admin/long-stay/payments", label: "Payments", Icon: Wallet },
  { href: "/admin/long-stay/inspections", label: "Inspections", Icon: ClipboardCheck },
  { href: "/admin/long-stay/tenants", label: "Tenant IDs", Icon: ShieldCheck },
  { href: "/admin/long-stay/enquiries", label: "Ask NoLSAF", Icon: MessageCircleQuestion },
];

const driverDetails: Item[] = [
  { href: "/admin/drivers", label: "Overview", Icon: LayoutDashboard, also: ["/admin/drivers/dashboard"] },
  { href: "/admin/drivers/vetting", label: "Vetting", Icon: ShieldCheck },
  { href: "/admin/drivers/all", label: "Drivers", Icon: Truck, also: ["/admin/drivers/file", "/admin/drivers/audit"] },
  { href: "/admin/drivers/trips", label: "Trips", Icon: Calendar },
  { href: "/admin/drivers/trips/scheduled", label: "Scheduled trips", Icon: CalendarRange },
  { href: "/admin/drivers/invoices", label: "Payouts", Icon: Wallet, also: ["/admin/drivers/paid", "/admin/drivers/revenues"] },
  { href: "/admin/drivers/levels", label: "Rewards", Icon: Trophy, also: ["/admin/drivers/bonuses", "/admin/drivers/referrals"] },
  { href: "/admin/drivers/reminders", label: "Notices", Icon: Bell },
];

const groupStayDetails: Item[] = [
  // Ordered as a group stay flows: request, match an owner, offers, booking, its guests and services, then money.
  { href: "/admin/group-stays", label: "Overview", Icon: LayoutDashboard },
  { href: "/admin/group-stays/requests", label: "Requests", Icon: FileText },
  { href: "/admin/group-stays/assignments", label: "Owner matching", Icon: Handshake },
  { href: "/admin/group-stays/claims", label: "Owner offers", Icon: Gift },
  { href: "/admin/group-stays/bookings", label: "Bookings", Icon: Calendar },
  { href: "/admin/group-stays/passengers", label: "Guests", Icon: Users },
  { href: "/admin/group-stays/arrangements", label: "Extra services", Icon: Settings },
  { href: "/admin/group-stays/revenue", label: "Revenue", Icon: TrendingUp },
  { href: "/admin/group-stays/payouts", label: "Owner earnings", Icon: Wallet },
];

const agentsDetails: Item[] = [
  { href: "/admin/agents/dashboard", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/admin/agents/tour-operators", label: "Tour Operator", Icon: Building2 },
  { href: "/admin/agents/tour-bookings", label: "Tour Booking", Icon: Calendar },
  { href: "/admin/agents/tour-experience", label: "Tour Experience", Icon: BarChart3 },
  { href: "/admin/agents/tour-revenue", label: "Tour Revenue", Icon: TrendingUp },
  { href: "/admin/agents", label: "All Agents", Icon: Users },
  { href: "/admin/agents/ai", label: "Twiga", Icon: MessageSquare },
];

const cancellationsDetails: Item[] = [
  { href: "/admin/cancellations", label: "Dashboard", Icon: LayoutDashboard },
];

const nrmsDetails: Item[] = [
  { href: "/admin/nrms", label: "Directory", Icon: LayoutDashboard },
  { href: "/admin/nrms/karibu", label: "Karibu NoLSAF", Icon: Handshake },
  { href: "/admin/nrms/agents", label: "Agency verification", Icon: Users },
  { href: "/admin/nrms/merchants", label: "Merchant onboarding", Icon: BadgeCheck },
  { href: "/admin/nrms/partnerships", label: "Partnership oversight", Icon: Handshake },
  { href: "/admin/nrms/channels", label: "OTA Control", Icon: KeyRound },
  { href: "/admin/nrms/billing", label: "PAYG Billing", Icon: Wallet },
  { href: "/admin/nrms/pricing", label: "Pricing & Levers", Icon: Coins },
  { href: "/admin/nrms/reconciliation", label: "Reconciliation", Icon: Receipt },
  { href: "/admin/nrms/integrity", label: "Integrity Signals", Icon: Activity },
  { href: "/admin/nrms/support", label: "Support Snapshot", Icon: Eye },
  { href: "/admin/nrms/health", label: "System Health", Icon: Activity },
];

const salesDetails: Item[] = [
  { href: "/admin/sales/partners", label: "Sales partners", Icon: Users },
  { href: "/admin/sales", label: "Conversion review", Icon: ShieldCheck },
  { href: "/admin/sales/teams", label: "Team health", Icon: Trophy },
  { href: "/admin/sales/leaderboard", label: "Leaderboard", Icon: Trophy },
  { href: "/admin/sales/distribution", label: "Distribution", Icon: Activity },
  { href: "/admin/sales/events", label: "Event Management", Icon: Calendar },
  { href: "/admin/sales/finance", label: "Finance", Icon: Wallet },
  { href: "/admin/sales/agency", label: "Agency Desk", Icon: Briefcase },
  { href: "/admin/sales/materials", label: "Learning materials", Icon: FileText },
];

const userDetails: Item[] = [
  { href: "/admin/users", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/admin/users/list", label: "All Users", Icon: Users },
  { href: "/admin/users/transport-bookings", label: "Transport Bookings", Icon: Truck },
  { href: "/admin/users/bookings", label: "Travellers", Icon: Calendar },
];

const managementDetails: Item[] = [
  { href: "/admin/management", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/admin/lifecycle-health", label: "Lifecycle Health", Icon: Activity },
  { href: "/admin/observability", label: "Observability", Icon: Activity },
  { href: "/admin/impact-center", label: "Technical Impact", Icon: AlertTriangle },
  { href: "/admin/management/reports", label: "Reports", Icon: FileText },
  { href: "/admin/management/audit-log", label: "Audit Log", Icon: ShieldCheck },
  { href: "/admin/management/no4p-otp", label: "No4P OTP", Icon: KeyRound },
  { href: "/admin/management/bookings", label: "Bookings", Icon: Calendar },
  { href: "/admin/management/careers", label: "Careers", Icon: Briefcase },
  { href: "/admin/management/invoices", label: "Invoices", Icon: Receipt },
  { href: "/admin/management/ip-allowlist", label: "IP Allowlist", Icon: ListFilter },
  { href: "/admin/management/owners", label: "Owners", Icon: Building2 },
  { href: "/admin/management/pickup-points", label: "Pickup Points", Icon: MapPin },
  { href: "/admin/management/podcasts", label: "Podcasts", Icon: Play },
  { href: "/admin/management/trust-partners", label: "Trust Partners", Icon: Award },
  { href: "/admin/management/trust-verification", label: "Trust & Verification", Icon: BadgeCheck },
  { href: "/admin/management/nolscope", label: "NoLScope Rates", Icon: Calculator },
  { href: "/admin/management/currency", label: "Currency Rates", Icon: Coins },
  { href: "/admin/management/service-availability", label: "Service Availability", Icon: MapPin },
  { href: "/admin/management/settings", label: "Settings", Icon: Settings },
  { href: "/admin/management/app-distribution", label: "App Distribution", Icon: Smartphone },
  { href: "/admin/management/updates", label: "Updates", Icon: Megaphone },
  { href: "/admin/management/newsletter", label: "Newsletter", Icon: Send },
  { href: "/admin/management/users", label: "Users", Icon: Users },
];

/** Every admin page with the section it lives in. Used by the header's jump search and breadcrumb. */
export const ADMIN_NAV_PAGES: Array<{ href: string; label: string; section: string }> = [
  { href: "/admin/home", label: "Home", section: "Pages" },
  { href: "/admin/finance", label: "All Revenue", section: "Pages" },
  { href: "/admin/channels", label: "Channels", section: "Pages" },
  { href: "/admin/expenses", label: "Expenses", section: "Pages" },
  { href: "/admin/goals", label: "Goals and Route", section: "Pages" },
  { href: "/admin/security", label: "Security Centre", section: "Pages" },
  { href: "/admin/action-center", label: "Action Center", section: "Pages" },
  { href: "/admin/disbursements", label: "Disbursements", section: "Pages" },
  ...([
    ["Owners", adminDetails],
    ["Drivers", driverDetails],
    ["Users", userDetails],
    ["Group Stay", groupStayDetails],
    ["Long Stay", longStayDetails],
    ["Event hire", eventHireDetails],
    ["No4P Agents", agentsDetails],
    ["NRMS", nrmsDetails],
    ["Sales partners", salesDetails],
    ["Cancellations", cancellationsDetails],
    ["Management", managementDetails],
  ] as const).flatMap(([section, items]) => items.map((i) => ({ href: i.href, label: i.label, section }))),
];

type Entry = Item & {
  /** Only the exact path is active, not pages below it. */
  exact?: boolean;
  waiting?: number;
  pages?: Item[];
};

/** "/admin" is a page of its own, not the parent of every admin page. */
const under = (path: string, href: string) => path === href || (href !== "/admin" && path.startsWith(href + "/"));
const rowActive = (path: string, row: Entry) => (row.exact ? path === row.href : under(path, row.href)) || Boolean(row.also?.some((href) => under(path, href)));

/**
 * The admin side menu. `slim` shows icons only. `floating` is the slim menu
 * opened by the pointer: groups start closed there, so rows do not move away
 * from the pointer.
 */
export default function AdminNav({ slim = false, floating = false }: { slim?: boolean; floating?: boolean }) {
  const path = usePathname() ?? "";
  const router = useRouter();
  const twigaWaiting = useTwigaQueueCount();
  const nav = useAdminNavCounts();
  const longStayWaiting = (nav?.tenantIds ?? 0) + (nav?.longStays ?? 0) + (nav?.inspections ?? 0) + (nav?.enquiries ?? 0) + (nav?.longStayRequests ?? 0) + (nav?.longStayAddons ?? 0);
  const waitingAt: Record<string, number> = {
    "/admin/agents/ai": twigaWaiting,
    "/admin/properties/previews": nav?.listings ?? 0,
    "/admin/long-stay/requests": nav?.longStayRequests ?? 0,
    "/admin/long-stay/addons": nav?.longStayAddons ?? 0,
    "/admin/long-stay/tenants": nav?.tenantIds ?? 0,
    "/admin/long-stay/tenancies": nav?.longStays ?? 0,
    "/admin/long-stay/inspections": nav?.inspections ?? 0,
    "/admin/long-stay/enquiries": nav?.enquiries ?? 0,
    "/admin/payments": nav?.payouts ?? 0,
    "/admin/group-stays/requests": nav?.groupStays ?? 0,
  };

  const sections: Array<{ title: string | null; rows: Entry[] }> = [
    {
      title: null,
      rows: [
        { href: "/admin/home", label: "Home", Icon: Home },
        { href: "/admin/finance", label: "All Revenue", Icon: TrendingUp, exact: true },
        { href: "/admin/channels", label: "Channels", Icon: BarChart3 },
        { href: "/admin/expenses", label: "Expenses", Icon: Receipt },
        // Goals, sales, event hire, security and disbursements open their own workspace.
        { href: "/admin/goals", label: "Goals and Route", Icon: Target },
        { href: "/admin/sales/partners", label: "Sales partners", Icon: Briefcase },
        { href: "/admin/event-hire", label: "Event hire", Icon: PartyPopper },
        { href: "/admin/security", label: "Security Centre", Icon: ShieldCheck },
        { href: "/admin/action-center", label: "Action Center", Icon: AlertTriangle },
        { href: "/admin/disbursements", label: "Disbursements", Icon: Send, waiting: nav?.payouts },
        { href: "/admin", label: "Owners", Icon: Building2, exact: true, also: ["/admin/owners", "/admin/bookings", "/admin/properties", "/admin/payments", "/admin/revenue"], waiting: nav?.listings, pages: adminDetails },
        { href: "/admin/drivers", label: "Drivers", Icon: Truck, waiting: nav?.trips, pages: driverDetails },
        { href: "/admin/users", label: "Users", Icon: Users, pages: userDetails },
      ],
    },
    {
      title: "Programs",
      rows: [
        { href: "/admin/group-stays", label: "Group Stay", Icon: Users, waiting: nav?.groupStays, pages: groupStayDetails },
        { href: "/admin/long-stay", label: "Long Stay", Icon: CalendarRange, waiting: longStayWaiting, pages: longStayDetails },
        { href: "/admin/agents/dashboard", label: "No4P Agents", Icon: Bot, also: ["/admin/agents"], waiting: twigaWaiting, pages: agentsDetails },
        { href: "/admin/nrms", label: "NRMS", Icon: Hotel, pages: nrmsDetails },
      ],
    },
    {
      title: "Admin",
      rows: [
        { href: "/admin/cancellations", label: "Cancellations", Icon: Ban, waiting: nav?.cancellations },
        { href: "/admin/management", label: "Management", Icon: Settings, also: ["/admin/observability", "/admin/lifecycle-health", "/admin/impact-center"], pages: managementDetails },
      ],
    },
  ];

  // One group is open at a time: the one you are in, until you open another.
  const here = sections.flatMap((section) => section.rows).find((row) => row.pages && rowActive(path, row))?.label ?? null;
  const [openGroup, setOpenGroup] = useState<string | null>(here);
  useEffect(() => setOpenGroup((group) => (slim ? null : floating ? group : here)), [here, slim, floating]);

  // A long group can open below the edge: once open, bring the page you are on into view.
  const menuRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (slim || floating) return;
    const timer = window.setTimeout(() => {
      const menu = menuRef.current;
      const page = menu?.querySelector('a[aria-current="page"]');
      if (!menu || !page) return;
      const box = menu.getBoundingClientRect();
      const row = page.getBoundingClientRect();
      if (row.bottom > box.bottom - 40) menu.scrollBy({ top: row.bottom - box.bottom + 90, behavior: "smooth" });
      else if (row.top < box.top) menu.scrollBy({ top: row.top - box.top - 40, behavior: "smooth" });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [path, slim, floating]);

  const count = (n: number | undefined) => (n ? <span className={styles.count} aria-label={`${n} waiting`}>{n > 99 ? "99+" : n}</span> : null);

  return (
    <nav ref={menuRef} className={styles.menu} data-slim={slim || undefined} aria-label="Admin pages">
      {sections.map((section) => (
        <div key={section.title ?? "pages"}>
          {section.title && <p className={styles.title}><span>{section.title}</span></p>}
          {section.rows.map((row) => {
            const active = rowActive(path, row);
            const { pages } = row;
            if (!pages) {
              return (
                <Link key={row.href} href={row.href} className={styles.row} data-active={active || undefined} aria-current={active ? "page" : undefined} title={slim ? row.label : undefined}>
                  <row.Icon aria-hidden /><span className={styles.name}>{row.label}</span>{count(row.waiting)}
                </Link>
              );
            }
            const open = !slim && openGroup === row.label;
            // The longest page path that contains this one, so a page and its parent are never both marked.
            const current = pages.filter((page) => under(path, page.href) || page.also?.some((href) => under(path, href))).sort((a, b) => b.href.length - a.href.length)[0];
            return (
              <div key={row.href}>
                <button type="button" className={styles.row} data-active={active || undefined} aria-expanded={open} title={slim ? row.label : undefined} onClick={() => (slim ? router.push(row.href) : setOpenGroup(open ? null : row.label))}>
                  <row.Icon aria-hidden /><span className={styles.name}>{row.label}</span>{!open && count(row.waiting)}<ChevronRight className={styles.turn} aria-hidden />
                </button>
                <div className={styles.sub} data-open={open || undefined}>
                  <div>
                    {pages.map((page) => (
                      <Link key={page.href} href={page.href} data-active={page === current || undefined} aria-current={page === current ? "page" : undefined}>
                        <span className={styles.name}>{page.label}</span>{count(waitingAt[page.href])}
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
