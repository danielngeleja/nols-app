"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import React from "react";
import { Home, LayoutDashboard, Users, Truck, LineChart, Building2, Calendar, FileText, Wallet, Settings, ChevronDown, ChevronLeft, ChevronRight, ShieldCheck, Receipt, ListFilter, Award, Megaphone, UserPlus, Trophy, Bell, BarChart3, Activity, Eye, Briefcase, MessageSquare, Ban, Bot, Gift, KeyRound, Play, Calculator, AlertTriangle, TrendingUp, Coins, MapPin, Hotel, Send, Handshake, BadgeCheck, Smartphone, ClipboardCheck, MessageCircleQuestion, CalendarRange, PartyPopper, Target } from "lucide-react";
import { useEffect, useState } from "react";
import apiClient from "@/lib/apiClient";
import { useAdminNavCounts } from "@/lib/useAdminNavCounts";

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

/** Motion for the dark rail; all of it stops under reduced motion. */
const SIDEBAR_MOTION_CSS = `
  @keyframes sbNotch { from { transform: scaleY(0); opacity: 0; } to { transform: none; opacity: 1; } }
  @keyframes sbIn { from { opacity: 0; transform: translateX(-6px); } to { opacity: 1; transform: none; } }
  @keyframes sbPop { from { opacity: 0; transform: scale(.6); } to { opacity: 1; transform: none; } }
  @keyframes sbPing { 0% { transform: scale(1); opacity: .7; } 80%, 100% { transform: scale(2.6); opacity: 0; } }
  .sb-notch { transform-origin: center; animation: sbNotch .35s cubic-bezier(.2,.8,.2,1) both; }
  .sb-in { animation: sbIn .28s cubic-bezier(.2,.8,.2,1) both; }
  .sb-pop { animation: sbPop .3s cubic-bezier(.3,1.4,.5,1) both; }
  .sb-ping { animation: sbPing 2s cubic-bezier(0,0,.2,1) infinite; }
  @media (prefers-reduced-motion: reduce) { .sb-notch, .sb-in, .sb-pop, .sb-ping { animation: none !important; } }
`;

/** The glowing notch that marks the page you are on (dark rail). */
function ActiveNotch() {
  return <span className="pointer-events-none sb-notch absolute -left-px top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-emerald-300 shadow-[0_0_10px_2px_rgba(110,231,183,0.55)]" aria-hidden />;
}

/** Small count pill for a sidebar row. */
function CountBadge({ count, dark }: { count: number; dark: boolean }) {
  if (count <= 0) return null;
  if (dark) {
    return (
      <span aria-label={`${count} waiting`} className="sb-pop inline-flex h-[18px] shrink-0 items-center gap-1 rounded-full bg-amber-400/[0.14] px-1.5 text-[10.5px] font-bold tabular-nums text-amber-200 ring-1 ring-inset ring-amber-300/25">
        <span className="relative flex h-1.5 w-1.5" aria-hidden><span className="sb-ping absolute inset-0 rounded-full bg-amber-400" /><span className="relative h-1.5 w-1.5 rounded-full bg-amber-400" /></span>
        {count > 99 ? "99+" : count}
      </span>
    );
  }
  return (
    <span
      aria-label={`${count} waiting`}
      className={`relative inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none ${
        dark ? "bg-amber-400 text-amber-950" : "bg-red-500 text-white"
      }`}
    >
      <span className="absolute inset-0 animate-ping rounded-full bg-amber-400/40" aria-hidden />
      <span className="relative">{count > 99 ? "99+" : count}</span>
    </span>
  );
}

type Item = {
  href: string;
  label: string;
  Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  /** Other pages this row stands for, e.g. the tabs of one workspace. */
  also?: string[];
};

type SidebarVariant = "light" | "dark";

function Item({
  href,
  label,
  Icon,
  isSubItem = false,
  collapsed = false,
  path,
  variant,
  badge = 0,
  exact = false,
  also = [],
}: {
  href: string;
  label: string;
  Icon?: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  isSubItem?: boolean;
  collapsed?: boolean;
  path: string | null;
  variant: SidebarVariant;
  badge?: number;
  /** Only the exact path is active, not pages below it that have their own item. */
  exact?: boolean;
  also?: string[];
}) {
  const active = path === href || (!exact && path?.startsWith(href + "/")) || also.some((p) => path === p || Boolean(path?.startsWith(p + "/")));
  const dark = variant === "dark";

  // Dark variant mirrors the NRMS workspace sidebar exactly (see
  // app/(owner)/owner/nrms/layout.tsx): no icon border, tile tints only, and the
  // glyph inherits the row's text colour instead of a fixed teal.
  const iconWrapClass = dark
    ? active
      ? "bg-emerald-300/15 text-emerald-200 shadow-[0_0_14px_rgba(110,231,183,0.22)] duration-200 group-hover:scale-110"
      : "bg-white/[0.04] duration-200 group-hover:scale-110 group-hover:bg-white/[0.1] group-hover:text-emerald-100"
    : active
      ? "bg-[#02665e]/10 border border-[#02665e]/15"
      : "bg-[#02665e]/5 border border-[#02665e]/10";

  const iconClass = dark ? "" : "text-[#02665e]";
  
  if (collapsed) {
    return (
      <Link
        href={href}
        title={label}
        className={dark
          ? `group relative no-underline hover:no-underline flex min-h-9 items-center justify-center rounded-lg border px-2 text-[13px] font-semibold transition
            ${active
              ? "border-transparent bg-transparent bg-gradient-to-r from-emerald-300/[0.16] via-emerald-300/[0.04] to-transparent text-white"
              // bg-transparent is required, not redundant: Tailwind preflight is
              // disabled, so a <button> with no background falls back to the UA
              // default (light grey) and hides the label.
              : "border-transparent bg-transparent text-emerald-50/65 hover:border-white/5 hover:bg-white/[0.07] hover:text-white"}
            focus:outline-none focus-visible:ring-2 focus-visible:ring-white/20`
          : `group relative no-underline flex items-center justify-center rounded-lg p-3 text-sm font-medium transition-colors duration-200
            bg-white/70 border shadow-sm backdrop-blur-[2px]
            ${active
              ? "text-[#02665e] border-[#02665e]/20 bg-[#02665e]/5"
              : "text-[#02665e] border-[#02665e]/10 hover:bg-[#02665e]/5 hover:border-[#02665e]/20"}
            focus:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/25`}
      >
        {dark && active ? <ActiveNotch /> : null}
        {Icon ? (
          dark ? (
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition ${iconWrapClass}`}>
              <Icon className="h-3.5 w-3.5" aria-hidden />
            </span>
          ) : (
            <span className={`grid place-items-center rounded-md h-12 w-12 ${iconWrapClass}`}>
              <Icon className={`h-6 w-6 ${iconClass}`} aria-hidden />
            </span>
          )
        ) : null}
        {badge > 0 && (
          <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-[#0b1f1c]" aria-label={`${badge} waiting`} />
        )}
        {/* Tooltip for collapsed state */}
        <span className={`absolute left-full ml-2 px-2 py-1 text-xs font-medium rounded opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-50 transition-opacity duration-200 ${dark ? "text-white bg-black/70 border border-white/10" : "text-white bg-gray-900"}`}>
          {label}
        </span>
      </Link>
    );
  }
  
  return (
    <Link
      href={href}
      title={label}
      className={dark
        ? `group relative no-underline hover:no-underline flex min-h-9 items-center gap-2.5 rounded-lg border px-2.5 text-[13px] font-semibold transition-all duration-200 ease-out
          ${active
            ? isSubItem
              ? "border-transparent bg-white/[0.07] text-white"
              : "border-transparent bg-transparent bg-gradient-to-r from-emerald-300/[0.16] via-emerald-300/[0.04] to-transparent text-white"
            : "border-transparent bg-transparent text-emerald-50/65 hover:border-white/5 hover:bg-white/[0.07] hover:text-white"}
          focus:outline-none focus-visible:ring-2 focus-visible:ring-white/20
          ${isSubItem ? `min-h-8 ${active ? "font-semibold" : "font-medium text-emerald-50/55"}` : ""}`
        : `group no-underline flex items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium
          transition-colors duration-200 border bg-white/90 shadow-sm
          ${active
            ? "text-[#02665e] border-[#02665e]/20 bg-[#02665e]/5"
            : "text-[#02665e] border-[#02665e]/10 hover:bg-[#02665e]/5 hover:border-[#02665e]/20"}
          focus:outline-none focus-visible:ring-2 focus-visible:ring-[#02665e]/25
          ${isSubItem ? "ml-3 pl-3" : ""}`}
    >
      {dark ? (
        <>
          {active && !isSubItem ? <ActiveNotch /> : null}
          {/* Each sub page is a node on the group's rail: lit where you are, amber where work waits, hollow when quiet */}
          {isSubItem ? (
            <span
              className={`pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-full ${
                active
                  ? "-left-[14.5px] h-[9px] w-[9px] bg-emerald-300 shadow-[0_0_10px_2px_rgba(110,231,183,0.6)]"
                  : badge > 0
                    ? "-left-[13.5px] h-[7px] w-[7px] bg-amber-400 shadow-[0_0_6px_1px_rgba(251,191,36,0.55)]"
                    : "-left-[12.5px] h-[5px] w-[5px] border border-solid border-white/25 bg-[#0c2723] group-hover:border-white/60"
              }`}
              aria-hidden
            />
          ) : null}
          {Icon && !isSubItem ? (
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition ${iconWrapClass}`}>
              <Icon className="h-3.5 w-3.5" aria-hidden />
            </span>
          ) : null}
          <span className="min-w-0 flex-1 truncate whitespace-nowrap transition-transform duration-200 ease-out group-hover:translate-x-0.5">{label}</span>
          <CountBadge count={badge} dark />
        </>
      ) : (
        <>
          <div className="flex items-center gap-3 min-w-0">
            {Icon ? (
              <span className={`grid place-items-center rounded-md h-9 w-9 ${iconWrapClass}`}>
                <Icon className={`h-4 w-4 ${iconClass}`} aria-hidden />
              </span>
            ) : null}
            <span className={`${isSubItem ? "text-[13px]" : ""} truncate whitespace-nowrap`}>{label}</span>
          </div>
          <span className="flex items-center gap-2">
            <CountBadge count={badge} dark={false} />
            <ChevronRight
              className={`h-4 w-4 opacity-60 flex-shrink-0 transition-opacity text-[#02665e] ${active ? "opacity-85" : "group-hover:opacity-85"}`}
              aria-hidden
            />
          </span>
        </>
      )}
    </Link>
  );
}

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

// Detailed admin links (analytics, owners, bookings, properties, etc.) remain reachable from the Admin dashboard page.

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export default function AdminNav({ variant = "light", collapsed = false }: { variant?: "light" | "dark"; collapsed?: boolean }) {
  const path = usePathname();
  const dark = variant === "dark";
  const [adminOpen, setAdminOpen] = useState(false);
  const [driverOpen, setDriverOpen] = useState(false);
  const [managementOpen, setManagementOpen] = useState(false);
  const [usersOpen, setUsersOpen] = useState(false);
  const [groupStayOpen, setGroupStayOpen] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(false);
  const twigaWaiting = useTwigaQueueCount();
  const nav = useAdminNavCounts();
  const ownerQueueCount = nav?.listings ?? 0;
  const longStayQueueCount = (nav?.tenantIds ?? 0) + (nav?.longStays ?? 0) + (nav?.inspections ?? 0) + (nav?.enquiries ?? 0) + (nav?.longStayRequests ?? 0) + (nav?.longStayAddons ?? 0);
  const [longStayOpen, setLongStayOpen] = useState(false);
  const badges: Record<string, number> = {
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
    "/admin/cancellations": nav?.cancellations ?? 0,
  };
  const [cancellationsOpen, setCancellationsOpen] = useState(false);
  const [nrmsOpen, setNrmsOpen] = useState(false);

  const activeSection = (() => {
    if (!path) return null;
    if (path === "/admin/home") return "Home";
    if (path.startsWith("/admin/action-center")) return "Action Center";
    if (path.startsWith("/admin/nrms")) return "NRMS";
    if (path.startsWith("/admin/sales")) return "Sales";
    if (path.startsWith("/admin/drivers")) return "Drivers";
    if (path.startsWith("/admin/users")) return "Users";
    if (path.startsWith("/admin/group-stays")) return "Group Stay";
    if (path === "/admin/event-hire" || path.startsWith("/admin/event-hire/")) return "Event hire";
    if (path === "/admin/long-stay" || path.startsWith("/admin/long-stay/")) return "Long Stay";
    if (path.startsWith("/admin/agents")) return "No4P Agents";
    if (path.startsWith("/admin/cancellations")) return "Cancellations";
    if (path.startsWith("/admin/observability")) return "Management";
    if (path.startsWith("/admin/lifecycle-health")) return "Management";
    if (path.startsWith("/admin/impact-center")) return "Management";
    if (path.startsWith("/admin/management")) return "Management";
    if (
      path === "/admin" ||
      path === "/admin/owners" ||
      path.startsWith("/admin/owners/") ||
      path === "/admin/bookings" ||
      path.startsWith("/admin/bookings/") ||
      path === "/admin/properties" ||
      path.startsWith("/admin/properties/") ||
      path === "/admin/payments" ||
      path.startsWith("/admin/payments/") ||
      path === "/admin/revenue" ||
      path.startsWith("/admin/revenue/")
    ) {
      return "Owners";
    }
    return null;
  })();

  // Dark variant uses the NRMS group label: plain uppercase text, no leading dot
  // and no hairline rule.
  const SectionHeader = ({ title, active }: { title: string; active: boolean }) => {
    if (dark) {
      return (
        <p className="mb-1.5 mt-0 px-2.5 text-[9px] font-bold uppercase tracking-[0.18em] text-emerald-100/45">
          {title}
        </p>
      );
    }
    return (
      <div className="px-1">
        <div className="flex items-center gap-3 px-3">
          <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-[#02665e]" : "bg-[#02665e]/35"}`} />
          <div className="text-[10px] font-semibold tracking-[0.22em] uppercase text-[#02665e]/55">
            {title}
          </div>
          <div className="h-px flex-1 bg-[#02665e]/10" />
        </div>
      </div>
    );
  };

  const GroupHeader = ({ title, waiting = 0 }: { title: string; waiting?: number }) => {
    if (collapsed) return dark ? <span className="mx-auto my-2 block h-px w-6 bg-white/10" aria-hidden /> : null;
    if (dark) {
      return (
        <p className="mb-1.5 mt-3 flex items-center gap-2 px-2.5 text-[9px] font-bold uppercase tracking-[0.18em] text-emerald-100/45 first:mt-1">
          <span>{title}</span>
          <span className="h-px flex-1 bg-white/[0.07]" aria-hidden />
          {waiting > 0 ? <span className="normal-case tracking-normal text-[10px] font-semibold text-amber-200/80">{waiting} waiting</span> : null}
        </p>
      );
    }
    return (
      <div className="pt-2">
        <div className="px-3 text-[10px] font-semibold tracking-[0.26em] uppercase text-[#02665e]/45">
          {title}
        </div>
      </div>
    );
  };

  useEffect(() => {
    // Auto-open sections only when navigating to routes within that section
    // Default: all sections closed, /admin/home is the default landing page
    if (!path) return;
    const isAdminHome = path === "/admin/home";
    const isDrivers = path.startsWith("/admin/drivers");
    const isManagement = path.startsWith("/admin/management");
    const isObservability = path.startsWith("/admin/observability");
    const isImpactCenter = path.startsWith("/admin/impact-center");
    const isUsers = path.startsWith("/admin/users");
    const isGroupStay = path.startsWith("/admin/group-stays");
    const isAgents = path.startsWith("/admin/agents");
    const isCancellations = path.startsWith("/admin/cancellations");
    const isNrms = path.startsWith("/admin/nrms");
    // Owner (admin) mini-sidebar: open when on /admin (owners dashboard) or admin child routes
    // but NOT on /admin/home (which is the admin , not owners)
    const isAdminChildRoute = (path === "/admin" ||
                                path === "/admin/owners" || path.startsWith("/admin/owners/") ||
                                path === "/admin/bookings" || path.startsWith("/admin/bookings/") ||
                                path === "/admin/properties" || path.startsWith("/admin/properties/") ||
                                path === "/admin/payments" || path.startsWith("/admin/payments/") ||
                                path === "/admin/revenue" || path.startsWith("/admin/revenue/")) &&
                                !isAdminHome && !isDrivers && !isUsers && !isGroupStay && !isAgents && !isCancellations && !isManagement;
    setAdminOpen(isAdminChildRoute);
    // Driver mini-sidebar: open when on driver-related routes
    if (isDrivers) setDriverOpen(true);
    else setDriverOpen(false);
    // Management mini-sidebar: open when on management routes
    if (isManagement || isObservability || isImpactCenter) setManagementOpen(true);
    else setManagementOpen(false);
    // Group Stay mini-sidebar: open when on group stay routes
    if (isGroupStay) setGroupStayOpen(true);
    else setGroupStayOpen(false);
    // Long Stay mini-sidebar
    setLongStayOpen(path === "/admin/long-stay" || path.startsWith("/admin/long-stay/"));
    // Agents mini-sidebar: open when on agents routes
    if (isAgents) setAgentsOpen(true);
    else setAgentsOpen(false);
    // Cancellations mini-sidebar
    if (isCancellations) setCancellationsOpen(true);
    else setCancellationsOpen(false);
    // NRMS mini-sidebar
    if (isNrms) setNrmsOpen(true);
    else setNrmsOpen(false);
    // Visual chevrons for Users
    setUsersOpen(isUsers);
  }, [path]);

  // Collapsible section button component
  const CollapsibleButton = ({ 
    label, 
    Icon, 
    isOpen, 
    onClick, 
    collapsed,
    active,
    badge = 0,
    pages = 0,
  }: {
    label: string;
    Icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
    isOpen: boolean;
    onClick: () => void;
    collapsed: boolean;
    active: boolean;
    badge?: number;
    pages?: number;
  }) => {
    if (collapsed) {
      return (
        <button
          onClick={onClick}
          title={label}
          className={dark
            ? `group relative w-full appearance-none flex min-h-9 items-center justify-center rounded-lg border px-2 text-[13px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/20
              ${active
                ? "border-transparent bg-transparent bg-gradient-to-r from-emerald-300/[0.16] via-emerald-300/[0.04] to-transparent text-white"
                // bg-transparent is required, not redundant: Tailwind preflight is
              // disabled, so a <button> with no background falls back to the UA
              // default (light grey) and hides the label.
              : "border-transparent bg-transparent text-emerald-50/65 hover:border-white/5 hover:bg-white/[0.07] hover:text-white"}`
            : `group relative w-full flex items-center justify-center rounded-lg p-3 text-sm font-medium border transition-colors duration-200 focus:outline-none focus-visible:ring-2
              text-[#02665e] bg-white/70 border-[#02665e]/10
              ${active
                ? "bg-[#02665e]/6 border-[#02665e]/25"
                : "hover:bg-[#02665e]/5 hover:border-[#02665e]/20"}
              focus-visible:ring-[#02665e]/25`}
        >
          {dark && active ? <ActiveNotch /> : null}
          {dark ? (
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition ${active ? "bg-emerald-300/15 text-emerald-200 shadow-[0_0_14px_rgba(110,231,183,0.22)] duration-200 group-hover:scale-110" : "bg-white/[0.04] duration-200 group-hover:scale-110 group-hover:bg-white/[0.1] group-hover:text-emerald-100"}`}>
              <Icon className="h-3.5 w-3.5" aria-hidden />
            </span>
          ) : (
            <span className={`grid place-items-center rounded-md h-12 w-12 border ${active ? "bg-[#02665e]/10 border-[#02665e]/20" : "bg-[#02665e]/5 border-[#02665e]/10"}`}>
              <Icon className="h-6 w-6 text-[#02665e]" aria-hidden />
            </span>
          )}
          {/* Tooltip for collapsed state */}
          <span className={`absolute left-full ml-2 px-2 py-1 text-xs font-medium rounded opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-50 transition-opacity duration-200 ${dark ? "text-white bg-black/70 border border-white/10" : "text-white bg-gray-900"}`}>
            {label}
          </span>
        </button>
      );
    }
    
    return (
      <button
        onClick={onClick}
        title={label}
        className={dark
          ? `group relative w-full appearance-none flex min-h-9 items-center justify-between gap-2.5 rounded-lg border px-2.5 text-[13px] font-semibold transition-all duration-200 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-white/20
            ${active
              ? "border-transparent bg-transparent bg-gradient-to-r from-emerald-300/[0.16] via-emerald-300/[0.04] to-transparent text-white"
              // bg-transparent is required, not redundant: Tailwind preflight is
              // disabled, so a <button> with no background falls back to the UA
              // default (light grey) and hides the label.
              : "border-transparent bg-transparent text-emerald-50/65 hover:border-white/5 hover:bg-white/[0.07] hover:text-white"}`
          : `group w-full flex items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-semibold border transition-colors duration-200 focus:outline-none focus-visible:ring-2
            text-[#02665e] bg-white/90 border-[#02665e]/10 shadow-sm
            ${active
              ? "bg-[#02665e]/6 border-[#02665e]/25"
              : "hover:bg-[#02665e]/5 hover:border-[#02665e]/20"}
            focus-visible:ring-[#02665e]/25`}
      >
        <span className={`flex min-w-0 items-center ${dark ? "gap-2.5" : "gap-3"}`}>
          {dark && active ? <ActiveNotch /> : null}
          {dark ? (
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition ${active ? "bg-emerald-300/15 text-emerald-200 shadow-[0_0_14px_rgba(110,231,183,0.22)] duration-200 group-hover:scale-110" : "bg-white/[0.04] duration-200 group-hover:scale-110 group-hover:bg-white/[0.1] group-hover:text-emerald-100"}`}>
              <Icon className="h-3.5 w-3.5" aria-hidden />
            </span>
          ) : (
            <span className={`grid place-items-center rounded-md h-9 w-9 border ${active ? "bg-[#02665e]/10 border-[#02665e]/20" : "bg-[#02665e]/5 border-[#02665e]/10"}`}>
              <Icon className="h-4 w-4 text-[#02665e]" aria-hidden />
            </span>
          )}
          <span className="flex min-w-0 flex-col items-start text-left transition-transform duration-200 ease-out group-hover:translate-x-0.5">
            <span className="truncate whitespace-nowrap">{label}</span>
            {dark && isOpen && pages > 0 ? (
              <span className="truncate text-[10px] font-medium leading-tight text-emerald-100/45">
                {pages} {pages === 1 ? "page" : "pages"}
                {badge > 0 ? <span className="text-amber-200/90"> · {badge} waiting</span> : null}
              </span>
            ) : null}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {/* Folded group: the waiting count rides on the header. Open: the sub-item shows it. */}
          {!isOpen && <CountBadge count={badge} dark={dark} />}
          {dark ? (
            <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform duration-300 ease-out ${isOpen ? "rotate-90 opacity-80" : "opacity-45 group-hover:translate-x-0.5 group-hover:opacity-80"}`} aria-hidden />
          ) : isOpen ? (
            <ChevronDown className={`h-4 w-4 text-[#02665e] ${active ? "opacity-90" : "opacity-70"}`} aria-hidden />
          ) : (
            <ChevronRight className={`h-4 w-4 text-[#02665e] ${active ? "opacity-90" : "opacity-70"}`} aria-hidden />
          )}
        </span>
      </button>
    );
  };

  // Expanded children of a collapsible section. Dark variant renders them
  // Cloudflare-style: no repeated section header, children indented under a
  // single vertical guide-line rail, animated open/close. Light variant keeps
  // its existing header + spaced tiles so other surfaces are unaffected.
  const NestedGroup = ({
    open,
    title,
    active,
    items,
  }: {
    open: boolean;
    title: string;
    active: boolean;
    items: Item[];
  }) => {
    if (collapsed) return null;

    if (!dark) {
      if (!open) return null;
      return (
        <div className="mt-2">
          <SectionHeader title={title} active={active} />
          <div className="mt-2 space-y-2">
            {items.map(({ href, label, Icon, also }) => (
              <Item key={href} href={href} label={label} Icon={Icon} isSubItem collapsed={collapsed} path={path} variant={variant} badge={badges[href] ?? 0} also={also} exact={items.some((o) => o.href !== href && o.href.startsWith(href + "/"))} />
            ))}
          </div>
        </div>
      );
    }

    return (
      <div
        aria-hidden={!open}
        className={`grid overflow-hidden transition-[grid-template-rows,opacity] duration-300 ease-out ${
          open ? "grid-rows-[1fr] opacity-100" : "pointer-events-none grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="mb-1 ml-[1.35rem] mt-1 space-y-0.5 border-0 border-l border-solid border-white/10 pl-2.5">
            {items.map(({ href, label, Icon, also }, i) => (
              <div key={href} className={open ? "sb-in" : undefined} style={open ? { animationDelay: `${40 + i * 30}ms` } : undefined}>
                <Item href={href} label={label} Icon={Icon} isSubItem collapsed={collapsed} path={path} variant={variant} badge={badges[href] ?? 0} also={also} exact={items.some((o) => o.href !== href && o.href.startsWith(href + "/"))} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className={
        dark
          // The NRMS sidebar panel is the <aside> itself. This wrapper must stay
          // transparent or it paints a second panel inside the green rail.
          // h-full lets the nav scroll internally while the footer stays pinned.
          ? "flex h-full min-h-0 flex-col"
          : `rounded-lg border border-[#02665e]/10 shadow-[0_12px_30px_rgba(2,102,94,0.08)] ${collapsed ? "p-2 bg-gradient-to-b from-white via-white to-[#02665e]/[0.09]" : "p-3 bg-white"}`
      }
    >
      {dark ? <style>{SIDEBAR_MOTION_CSS}</style> : null}
      <div className={dark ? "sidebar-scroll min-h-0 flex-1 space-y-0.5 overflow-y-auto" : `space-y-2 ${collapsed ? "space-y-1" : ""}`}>
        <GroupHeader title="PAGES" waiting={(nav?.payouts ?? 0) + ownerQueueCount + (nav?.trips ?? 0)} />

        {/* Home */}
        <Item href="/admin/home" label="Home" Icon={Home} collapsed={collapsed} path={path} variant={variant} />

        {/* Platform-wide revenue across every stream; not owner-specific, so it stands at the top. */}
        <Item href="/admin/finance" label="All Revenue" Icon={TrendingUp} exact collapsed={collapsed} path={path} variant={variant} />

        {/* Which marketing channel brought each booking, and what it earned. */}
        <Item href="/admin/channels" label="Channels" Icon={BarChart3} collapsed={collapsed} path={path} variant={variant} />

        {/* NoLSAF's own costs; turns All Revenue into a contribution and net margin. */}
        <Item href="/admin/expenses" label="Expenses" Icon={Receipt} collapsed={collapsed} path={path} variant={variant} />

        {/* Company goals and the route to them: a self-contained workspace like Sales (opens its own page). */}
        <Item href="/admin/goals" label="Goals and Route" Icon={Target} collapsed={collapsed} path={path} variant={variant} />

        {/* Sales partners, teams and their payouts: a self-contained workspace like Expenses. */}
        <Item href="/admin/sales/partners" label="Sales partners" Icon={Briefcase} collapsed={collapsed} path={path} variant={variant} />

        {/* Event hire: a self-contained workspace like Sales (opens its own page), so it sits beside it. */}
        <Item href="/admin/event-hire" label="Event hire" Icon={PartyPopper} collapsed={collapsed} path={path} variant={variant} />

        {/* Security Centre: incidents, accounts at risk, sessions, rules. A self-contained workspace like Sales. */}
        <Item href="/admin/security" label="Security Centre" Icon={ShieldCheck} collapsed={collapsed} path={path} variant={variant} />

        {/* Unified business operations queue; specialist workflows remain in their existing sections. */}
        <Item href="/admin/action-center" label="Action Center" Icon={AlertTriangle} collapsed={collapsed} path={path} variant={variant} />

        {/* Cross-flow AzamPay payout queue (owner/tour/driver/sales). Self-contained
            workspace (own sidebar, own chrome) — this is just the entry point,
            same pattern as the owner-side NRMS Workspace link. */}
        <Item href="/admin/disbursements" label="Disbursements" Icon={Send} collapsed={collapsed} path={path} variant={variant} badge={nav?.payouts ?? 0} />

        {/* Admin/Owners */}
        {collapsed ? (
          <Item href="/admin" label="Owners" Icon={Building2} collapsed={collapsed} path={path} variant={variant} badge={ownerQueueCount} />
        ) : (
          <div className={dark && adminOpen ? "rounded-md bg-white/[0.035] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors" : undefined}>
            <CollapsibleButton 
              label="Owners" 
              Icon={Building2} 
              isOpen={adminOpen} 
              onClick={() => setAdminOpen(v => !v)}
              collapsed={collapsed}
              active={activeSection === "Owners"}
              badge={ownerQueueCount}
              pages={adminDetails.length}
            />
            <NestedGroup open={adminOpen} title="Owners" active={activeSection === "Owners"} items={adminDetails} />
          </div>
        )}

        {/* Drivers */}
        {collapsed ? (
          <Item href="/admin/drivers" label="Drivers" Icon={Truck} collapsed={collapsed} path={path} variant={variant} badge={nav?.trips ?? 0} />
        ) : (
          <div className={dark && driverOpen ? "rounded-md bg-white/[0.035] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors" : undefined}>
            <CollapsibleButton 
              label="Drivers" 
              Icon={Truck} 
              isOpen={driverOpen} 
              onClick={() => setDriverOpen(v => !v)}
              collapsed={collapsed}
              active={activeSection === "Drivers"}
              badge={nav?.trips ?? 0}
              pages={driverDetails.length}
            />
            <NestedGroup open={driverOpen} title="Drivers" active={activeSection === "Drivers"} items={driverDetails} />
          </div>
        )}

        {/* Users */}
        {collapsed ? (
          <Item href="/admin/users" label="Users" Icon={Users} collapsed={collapsed} path={path} variant={variant} />
        ) : (
          <div className={dark && usersOpen ? "rounded-md bg-white/[0.035] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors" : undefined}>
            <CollapsibleButton 
              label="Users" 
              Icon={Users} 
              isOpen={usersOpen} 
              onClick={() => setUsersOpen(v => !v)}
              collapsed={collapsed}
              active={activeSection === "Users"}
              pages={userDetails.length}
            />
            <NestedGroup open={usersOpen} title="Users" active={activeSection === "Users"} items={userDetails} />
          </div>
        )}

        <GroupHeader title="PROGRAMS" waiting={(nav?.groupStays ?? 0) + longStayQueueCount + twigaWaiting} />

        {/* Group Stay */}
        {collapsed ? (
          <Item href="/admin/group-stays" label="Group Stay" Icon={Users} collapsed={collapsed} path={path} variant={variant} badge={nav?.groupStays ?? 0} />
        ) : (
          <div className={dark && groupStayOpen ? "rounded-md bg-white/[0.035] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors" : undefined}>
            <CollapsibleButton 
              label="Group Stay" 
              Icon={Users} 
              isOpen={groupStayOpen} 
              onClick={() => setGroupStayOpen(v => !v)}
              collapsed={collapsed}
              active={activeSection === "Group Stay"}
              badge={nav?.groupStays ?? 0}
              pages={groupStayDetails.length}
            />
            <NestedGroup open={groupStayOpen} title="Group Stay" active={activeSection === "Group Stay"} items={groupStayDetails} />
          </div>
        )}

        {/* Long Stay */}
        {collapsed ? (
          <Item href="/admin/long-stay" label="Long Stay" Icon={CalendarRange} collapsed={collapsed} path={path} variant={variant} badge={longStayQueueCount} />
        ) : (
          <div className={dark && longStayOpen ? "rounded-md bg-white/[0.035] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors" : undefined}>
            <CollapsibleButton
              label="Long Stay"
              Icon={CalendarRange}
              isOpen={longStayOpen}
              onClick={() => setLongStayOpen(v => !v)}
              collapsed={collapsed}
              active={activeSection === "Long Stay"}
              badge={longStayQueueCount}
              pages={longStayDetails.length}
            />
            <NestedGroup open={longStayOpen} title="Long Stay" active={activeSection === "Long Stay"} items={longStayDetails} />
          </div>
        )}

        {/* Agents */}
        {collapsed ? (
          <Item href="/admin/agents/dashboard" label="No4P Agents" Icon={Bot} collapsed={collapsed} path={path} variant={variant} badge={twigaWaiting} />
        ) : (
          <div className={dark && agentsOpen ? "rounded-md bg-white/[0.035] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors" : undefined}>
            <CollapsibleButton 
              label="No4P Agents" 
              Icon={Bot} 
              isOpen={agentsOpen} 
              onClick={() => setAgentsOpen(v => !v)}
              collapsed={collapsed}
              active={activeSection === "No4P Agents"}
              badge={twigaWaiting}
              pages={agentsDetails.length}
            />
            <NestedGroup open={agentsOpen} title="No4P Agents" active={activeSection === "No4P Agents"} items={agentsDetails} />
          </div>
        )}

        {/* NRMS */}
        {collapsed ? (
          <Item href="/admin/nrms" label="NRMS" Icon={Hotel} collapsed={collapsed} path={path} variant={variant} />
        ) : (
          <div className={dark && nrmsOpen ? "rounded-md bg-white/[0.035] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors" : undefined}>
            <CollapsibleButton
              label="NRMS"
              Icon={Hotel}
              isOpen={nrmsOpen}
              onClick={() => setNrmsOpen(v => !v)}
              collapsed={collapsed}
              active={activeSection === "NRMS"}
              pages={nrmsDetails.length}
            />
            <NestedGroup open={nrmsOpen} title="NRMS" active={activeSection === "NRMS"} items={nrmsDetails} />
          </div>
        )}


        <GroupHeader title="ADMIN" waiting={nav?.cancellations ?? 0} />

        {/* Cancellations */}
        {collapsed ? (
          <Item href="/admin/cancellations" label="Cancellations" Icon={Ban} collapsed={collapsed} path={path} variant={variant} badge={nav?.cancellations ?? 0} />
        ) : (
          <div className={dark && cancellationsOpen ? "rounded-md bg-white/[0.035] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors" : undefined}>
            <CollapsibleButton 
              label="Cancellations" 
              Icon={Ban} 
              isOpen={cancellationsOpen} 
              onClick={() => setCancellationsOpen(v => !v)}
              collapsed={collapsed}
              active={activeSection === "Cancellations"}
              badge={nav?.cancellations ?? 0}
              pages={cancellationsDetails.length}
            />
            <NestedGroup open={cancellationsOpen} title="Cancellations" active={activeSection === "Cancellations"} items={cancellationsDetails} />
          </div>
        )}

        {/* Management */}
        {collapsed ? (
          <Item href="/admin/management" label="Management" Icon={Settings} collapsed={collapsed} path={path} variant={variant} />
        ) : (
          <div className={dark && managementOpen ? "rounded-md bg-white/[0.035] p-1 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)] transition-colors" : undefined}>
            <CollapsibleButton 
              label="Management" 
              Icon={Settings} 
              isOpen={managementOpen} 
              onClick={() => setManagementOpen(v => !v)}
              collapsed={collapsed}
              active={activeSection === "Management"}
              pages={managementDetails.length}
            />
            <NestedGroup open={managementOpen} title="Management" active={activeSection === "Management"} items={managementDetails} />
          </div>
        )}

      </div>

      {/* Collapse control, mirroring the NRMS sidebar footer. The admin layout owns
          the open/closed state and already listens for this event, so no prop
          plumbing is needed. Hidden below md because the rail itself is md-and-up. */}
      {dark && (
        <div className="mt-3 shrink-0 border-0 border-t border-solid border-white/10 bg-black/5 p-2.5">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("toggle-admin-sidebar"))}
            className={`group hidden h-8 cursor-pointer appearance-none items-center gap-2 rounded-lg border border-solid border-white/[0.06] bg-white/[0.05] text-[12px] font-semibold text-emerald-100/60 transition-all duration-200 [font-family:inherit] hover:border-white/10 hover:bg-white/10 hover:text-white md:flex ${collapsed ? "mx-auto w-8 justify-center" : "w-full justify-between px-2.5"}`}
            aria-label={collapsed ? "Expand admin sidebar" : "Collapse admin sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? null : <span>Collapse</span>}
            {collapsed
              ? <ChevronRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
              : <ChevronLeft className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-0.5" aria-hidden />}
          </button>
        </div>
      )}
    </div>
  );
}
