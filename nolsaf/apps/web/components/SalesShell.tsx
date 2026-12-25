"use client";

// Sales Partner Workspace shell: sidebar, header and the workspace switcher.
//
// Every page in the (sales) route group renders inside this. The shell shows
// nothing sensitive on its own: identity and contract standing come from
// /api/sales/me, which is entitlement gated on the server.
//
// See docs/SALES_PARTNER_WORKSPACE.md sections 9.1 and 9.7.
import { whileVisible } from "@/lib/whileVisible";
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  CalendarHeart,
  ClipboardCheck,
  Bell,
  BookOpen,
  Building2,
  Check,
  Copy,
  ChevronLeft,
  ChevronRight,
  FileSignature,
  FileText,
  Handshake,
  MapPinned,
  Headphones,
  IdCard,
  Trophy,
  Users,
  LayoutDashboard,
  LifeBuoy,
  Loader2,
  Menu,
  Send,
  Star,
  UsersRound,
  WalletCards,
  X,
} from "lucide-react";
import { useSalesWorkspace } from "@/components/sales/SalesWorkspaceContext";

/** "2026-10" as "Oct 2026". */
function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  if (!y || !m) return key;
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}
import apiClient from "@/lib/apiClient";
import { useSocket } from "@/hooks/useSocket";
import WorkspaceSwitcher from "@/components/WorkspaceSwitcher";
import SystemHealthPopover from "@/components/SystemHealthPopover";
export type { SalesMe } from "@/components/sales/SalesWorkspaceContext";

type NavGroup = "Workspace" | "Finance" | "Resources";
type NavItem = {
  href: string;
  label: string;
  Icon: typeof LayoutDashboard;
  group: NavGroup;
  teamLeadOnly?: boolean;
  regionLeadOnly?: boolean;
  agencyOnly?: boolean;
};

// Each item names its own section. Groups used to be cut by position, so
// turning "Hired events" on pushed Statements under Resources.
const NAV: NavItem[] = [
  { href: "/sales", label: "Overview", Icon: LayoutDashboard, group: "Workspace" },
  { href: "/sales/leads", label: "Leads", Icon: UsersRound, group: "Workspace" },
  { href: "/sales/properties", label: "Properties", Icon: Building2, group: "Workspace" },
  { href: "/sales/distribution", label: "Distribution", Icon: BarChart3, group: "Workspace" },
  { href: "/sales/events", label: "Manage Events", Icon: CalendarHeart, group: "Workspace" },
  { href: "/sales/inspections", label: "Inspections", Icon: ClipboardCheck, group: "Workspace" },
  { href: "/sales/leaderboard", label: "Leaderboard", Icon: Trophy, group: "Workspace" },
  { href: "/sales/team", label: "My team", Icon: Users, group: "Workspace", teamLeadOnly: true },
  { href: "/sales/region", label: "My region", Icon: MapPinned, group: "Workspace", regionLeadOnly: true },
  { href: "/sales/agency", label: "Agency Desk", Icon: Handshake, group: "Workspace", agencyOnly: true },
  ...(process.env.NEXT_PUBLIC_EVENT_HIRE_REQUESTS_ENABLED === "true"
    ? [{ href: "/sales/event-requests", label: "Hired events", Icon: Handshake, group: "Workspace" as const, agencyOnly: true }]
    : []),
  { href: "/sales/earnings", label: "Earnings", Icon: WalletCards, group: "Finance" },
  { href: "/sales/payouts", label: "Payouts", Icon: Send, group: "Finance" },
  { href: "/sales/statements", label: "Statements", Icon: FileText, group: "Finance" },
  { href: "/sales/contract", label: "Contract", Icon: FileSignature, group: "Resources" },
  { href: "/sales/id-card", label: "My ID card", Icon: IdCard, group: "Resources" },
  { href: "/sales/materials", label: "Marketing materials", Icon: BookOpen, group: "Resources" },
  { href: "/sales/notifications", label: "Notifications", Icon: Bell, group: "Resources" },
  { href: "/sales/support", label: "Support", Icon: LifeBuoy, group: "Resources" },
];

const NAV_GROUPS = (["Workspace", "Finance", "Resources"] as const).map((label) => ({
  label,
  items: NAV.filter((item) => item.group === label),
}));

/** How often the "which sections do I have" checks run again on their own. */
const ACCESS_RECHECK_MS = 5 * 60_000;
/** A page change rechecks at most this often. */
const ACCESS_MIN_GAP_MS = 30_000;

type AgencyDeskAccess = { status: "ACTIVE" | "PENDING_ACCEPTANCE" };

/** Status pill colours, per doc section 9.7. */
/** Partner-facing wording for API codes: "PROPOSAL_SENT" reads "Proposal sent". */
export function codeLabel(code: string | null | undefined): string {
  const value = String(code || "").trim().toUpperCase();
  if (!value) return "";
  const special: Record<string, string> = {
    NRMS: "NRMS",
    MARKETPLACE: "Marketplace",
    NRMS_AND_MARKETPLACE: "NRMS + Marketplace",
  };
  if (special[value]) return special[value];
  const words = value.replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function statusTone(status: string): string {
  const value = String(status || "").toUpperCase();
  if (["ACTIVE", "APPROVED", "AVAILABLE", "PAID", "VERIFIED", "CONVERTED"].includes(value)) {
    return "bg-green-50 text-green-800";
  }
  if (["PENDING", "TRIAL", "EXPIRING", "PROCESSING", "VALIDATING", "ELIGIBLE"].includes(value)) {
    return "bg-amber-50 text-amber-800";
  }
  if (["REJECTED", "SUSPENDED", "REVERSED", "TERMINATED", "FAILED", "LOST"].includes(value)) {
    return "bg-red-50 text-red-800";
  }
  if (["NEW", "VIEWED", "UNDER_REVIEW", "SENT", "SIGNED"].includes(value)) {
    return "bg-blue-50 text-blue-800";
  }
  return "bg-gray-100 text-gray-700";
}

export function initialsOf(name: string | null | undefined): string {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "SP";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
}

/** Short TZS for the top bar: 1.2M, 450k. */
function shortTzs(value: number): string {
  const n = Math.max(0, Math.round(value));
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

/**
 * The partner's photo inside a ring that fills as they move toward the next
 * level, with their standing as a dot on the corner. Progress is read without
 * a word of text; the name line carries the figure.
 */
function LevelRingAvatar({ name, avatarUrl, progress, status }: { name: string | null; avatarUrl: string | null; progress: number | null; status: string }) {
  const r = 21, c = 2 * Math.PI * r;
  const filled = progress === null ? 1 : Math.max(0, Math.min(1, progress));
  const value = String(status || "").toUpperCase();
  const dot = value === "ACTIVE" ? "bg-emerald-500" : ["SUSPENDED", "TERMINATED", "REJECTED"].includes(value) ? "bg-rose-500" : "bg-amber-500";
  return (
    <span className="relative grid h-12 w-12 shrink-0 place-items-center">
      <svg className="absolute inset-0 h-12 w-12 -rotate-90" viewBox="0 0 48 48" aria-hidden>
        <circle cx="24" cy="24" r={r} fill="none" stroke="#e3f1ec" strokeWidth="3" />
        <circle cx="24" cy="24" r={r} fill="none" stroke="#02665e" strokeWidth="3" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - filled)} className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatarUrl} alt="" className="relative h-[34px] w-[34px] rounded-full object-cover" />
      ) : (
        <span className="relative grid h-[34px] w-[34px] place-items-center rounded-full bg-[#0d302a] text-[11px] font-bold text-emerald-200">{initialsOf(name)}</span>
      )}
      <span className={`absolute bottom-0.5 right-0.5 h-3 w-3 rounded-full ring-2 ring-white ${dot}`} title={codeLabel(status)} aria-hidden />
    </span>
  );
}

/**
 * The agent code as a small tag beside the name. Partners read it out to
 * owners and paste it into forms, so one tap copies it.
 */
function AgentCodeTag({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);
  if (!code) return null;
  return (
    <button type="button"
      onClick={() => { void navigator.clipboard?.writeText(code).then(() => setCopied(true)).catch(() => {}); }}
      title={copied ? "Copied" : "Copy your agent code"}
      aria-label={copied ? `Agent code ${code} copied` : `Copy agent code ${code}`}
      className={`group hidden h-[22px] shrink-0 cursor-pointer items-center gap-1 rounded-md border border-solid px-1.5 font-mono text-[11px] [font-family:ui-monospace,monospace] transition-colors sm:inline-flex ${copied ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-neutral-200 bg-neutral-50 text-neutral-600 hover:border-[#9cc9bb] hover:bg-white hover:text-[#02665e]"}`}>
      {code}
      {copied ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3 opacity-40 group-hover:opacity-100" aria-hidden />}
    </button>
  );
}

function SalesShellContentSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        {[1, 2, 3].map((item) => (
          <div key={item} className="space-y-4 rounded-3xl bg-white p-6 shadow-[0_14px_35px_-34px_rgba(15,23,42,0.5)]">
            <div className="h-5 w-2/5 rounded-full bg-slate-200/80 animate-pulse" />
            <div className="space-y-3">
              <div className="h-3 rounded-full bg-slate-200/80 animate-pulse" />
              <div className="h-3 rounded-full bg-slate-200/80 animate-pulse" />
              <div className="h-3 w-3/4 rounded-full bg-slate-200/80 animate-pulse" />
            </div>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {[1, 2].map((item) => (
          <div key={item} className="rounded-3xl bg-white p-6 shadow-[0_14px_35px_-34px_rgba(15,23,42,0.5)]">
            <div className="h-5 w-1/3 rounded-full bg-slate-200/80 animate-pulse" />
            <div className="mt-4 space-y-3">
              <div className="h-3 rounded-full bg-slate-200/80 animate-pulse" />
              <div className="h-3 rounded-full bg-slate-200/80 animate-pulse" />
              <div className="h-3 w-2/3 rounded-full bg-slate-200/80 animate-pulse" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SalesOperationalFooter() {
  return (
    <footer
      aria-label="Sales workspace resources"
      className="mx-3 mb-3 mt-2 min-h-[3.75rem] shrink-0 rounded-2xl border border-neutral-200 bg-white px-4 py-2 shadow-sm sm:px-5"
    >
      <div className="grid min-h-[2.5rem] grid-cols-3 items-center gap-2 text-xs font-bold sm:text-sm">
        <Link
          href="/sales/contract"
          className="inline-flex items-center justify-self-start gap-1.5 rounded-lg px-1 py-1 text-violet-800 no-underline transition-colors hover:text-violet-950 hover:no-underline"
        >
          <FileSignature className="h-4 w-4" aria-hidden />
          Contract
        </Link>

        <SystemHealthPopover className="justify-self-center" />

        <Link
          href="/sales/support"
          className="inline-flex items-center justify-self-end gap-1.5 rounded-lg px-1 py-1 text-blue-700 no-underline transition-colors hover:text-blue-900 hover:no-underline"
        >
          <Headphones className="h-4 w-4" aria-hidden />
          Help
        </Link>
      </div>
    </footer>
  );
}

export default function SalesShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { me, loading, denied } = useSalesWorkspace();
  const { socket } = useSocket(undefined, { enabled: Boolean(me), joinDriverRoom: false });
  const [navigation, setNavigation] = useState<{ href: string; label: string } | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  // "My team" appears only for team leads; the server enforces it on every request.
  const [isTeamLead, setIsTeamLead] = useState(false);
  // "My region" appears only for Regional leads; the server enforces it too.
  const [isRegionLead, setIsRegionLead] = useState(false);
  // Last month's winning team, when it is this partner's team.
  const [topTeamMonth, setTopTeamMonth] = useState<string | null>(null);
  const [agencyDesk, setAgencyDesk] = useState<AgencyDeskAccess | null>(null);
  const accessCheckedAt = useRef(0);
  const accessAlive = useRef(true);

  /**
   * Which sections this partner has. Runs on load, on page changes, when the
   * window regains focus and every few minutes, so access an admin grants
   * shows up without a reload. Only a real "no" hides a section: a timeout,
   * rate limit or server error keeps the last answer instead of hiding it.
   */
  const refreshAccess = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - accessCheckedAt.current < ACCESS_MIN_GAP_MS) return;
    accessCheckedAt.current = now;
    const [team, agency] = await Promise.allSettled([
      apiClient.get("/api/sales/team/status"),
      apiClient.get("/api/sales/agency/status"),
    ]);
    if (!accessAlive.current) return;
    if (team.status === "fulfilled") {
      const data = team.value.data;
      setIsTeamLead(Boolean(data?.isTeamLead));
      setIsRegionLead(Boolean(data?.isRegionLead));
      setTopTeamMonth(data?.topTeam?.mine ? String(data.topTeam.month) : null);
    }
    if (agency.status === "fulfilled") {
      const status = String(agency.value.data?.status || "");
      setAgencyDesk(status === "ACTIVE" || status === "PENDING_ACCEPTANCE" ? { status } : null);
    } else if ((agency.reason as any)?.response?.status === 404) {
      // The server's definite answer: not granted, or revoked.
      setAgencyDesk(null);
    }
  }, []);

  useEffect(() => {
    accessAlive.current = true;
    void refreshAccess(true);
    const onFocus = () => void refreshAccess();
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => void refreshAccess(true), ACCESS_RECHECK_MS);
    return () => {
      accessAlive.current = false;
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [refreshAccess]);

  useEffect(() => {
    void refreshAccess();
  }, [pathname, refreshAccess]);

  // Unread count for the Notifications badges: refreshed on every page change,
  // once a minute, and at once when the notifications page marks one read.
  const refreshUnread = useCallback(async () => {
    try {
      const response = await apiClient.get("/api/sales/notifications", { params: { tab: "unread", page: 1, pageSize: 1 } });
      setUnreadCount(Math.max(0, Number(response.data?.totalUnread || 0)));
    } catch {
      // Keep the last known count; a badge is not worth an error message.
    }
  }, []);

  useEffect(() => {
    if (!me) return;
    void refreshUnread();
  }, [me, pathname, refreshUnread]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => {
      void refreshUnread();
      window.dispatchEvent(new Event("sales-notification-arrived"));
    };
    const onNotification = (notice: { type?: string } | null) => {
      if (notice?.type === "sales") refresh();
    };
    socket.on("connect", refresh);
    socket.on("notification:new", onNotification);
    return () => {
      socket.off("connect", refresh);
      socket.off("notification:new", onNotification);
    };
  }, [socket, refreshUnread]);

  useEffect(() => {
    if (!me) return;
    const stop = whileVisible(refreshUnread, 60_000);
    const onChanged = () => void refreshUnread();
    window.addEventListener("sales-notifications-changed", onChanged);
    return () => {
      stop();
      window.removeEventListener("sales-notifications-changed", onChanged);
    };
  }, [me, refreshUnread]);
  const unreadLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("sales-sidebar-collapsed") === "1");
    } catch {
      // Storage is optional; expanded is the safe default.
    }
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setNavigation(null);
  }, [pathname]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem("sales-sidebar-collapsed", next ? "1" : "0");
      } catch {
        // Keep the in-memory preference when storage is unavailable.
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!navigation) return;
    const timeout = window.setTimeout(() => setNavigation(null), 10_000);
    return () => window.clearTimeout(timeout);
  }, [navigation]);

  const handleWorkspaceNavigation = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const anchor = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href?.startsWith("/sales")) return;

      const nextPath = href.split(/[?#]/, 1)[0];
      if (nextPath === pathname) return;

      const destination = NAV.find((item) =>
        item.href === "/sales"
          ? nextPath === "/sales"
          : nextPath.startsWith(item.href),
      );
      setNavigation({
        href: nextPath,
        label: destination?.label || "Sales page",
      });
    },
    [pathname],
  );

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="h-8 w-8 rounded-full border-2 border-brand border-t-transparent animate-spin" aria-label="Loading" />
      </div>
    );
  }

  if (denied || !me) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="w-full max-w-md rounded-xl border border-gray-200 bg-white p-6 text-center">
          <h1 className="text-lg font-semibold text-gray-900">Sales workspace unavailable</h1>
          <p className="mt-2 text-sm text-gray-600">{denied || "Could not load your sales workspace."}</p>
          <WorkspaceSwitcher currentWorkspace="SALES" variant="standalone" />
        </div>
      </div>
    );
  }

  const contract = me.contract;
  const renderSidebar = (sidebarCollapsed: boolean) => (
    <aside
      className={`flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-solid border-[#12342f] bg-[#0b2420] text-white transition-[width] duration-200 ${
        sidebarCollapsed ? "w-[4.25rem]" : "w-[15.5rem]"
      }`}
    >
      <div className={`flex min-h-[4rem] shrink-0 items-center border-0 border-b border-solid border-white/10 ${sidebarCollapsed ? "justify-center px-2" : "gap-3 px-3.5"}`}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white">
          <Image
            src="/assets/NoLS2025-04.png"
            alt="NoLSAF"
            width={40}
            height={40}
            className="h-8 w-8 scale-[1.9] object-contain"
            priority
          />
        </span>
        {!sidebarCollapsed ? (
          <>
            <div className="min-w-0">
              <h1 className="m-0 truncate text-[14px] font-bold leading-tight">Sales workspace</h1>
              <p className="m-0 mt-0.5 truncate text-[11px] text-white/45">Partner growth and earnings</p>
            </div>
          </>
        ) : null}
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-3" aria-label="Sales workspace navigation">
        {NAV_GROUPS.map((group, groupIndex) => (
          <div key={group.label} className="mb-3 last:mb-0">
            {!sidebarCollapsed ? (
              <p className="mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35">
                {group.label}
              </p>
            ) : groupIndex > 0 ? (
              <div className="mx-auto mb-2 h-px w-6 bg-white/10" aria-hidden />
            ) : null}
            <div className="space-y-0.5">
              {group.items
                .filter((item) => (!item.teamLeadOnly || isTeamLead) && (!item.regionLeadOnly || isRegionLead) && (!item.agencyOnly || agencyDesk !== null))
                .map((item) => {
                // A newly granted desk waits for the partner to accept its terms.
                const deskTag = item.href === "/sales/agency" && agencyDesk?.status === "PENDING_ACCEPTANCE" ? "Accept" : null;
                const deskHint = deskTag ? "Accept the agency terms to open it" : null;
                const active = item.href === "/sales" ? pathname === "/sales" : pathname?.startsWith(item.href);
                const pending = navigation
                  ? item.href === "/sales"
                    ? navigation.href === "/sales"
                    : navigation.href.startsWith(item.href)
                  : false;
                const badge = item.href === "/sales/notifications" && unreadCount > 0 ? unreadLabel : null;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={deskHint ? `${item.label}: ${deskHint}` : sidebarCollapsed ? (badge ? `${item.label} (${badge} unread)` : item.label) : undefined}
                    aria-label={badge ? `${item.label}, ${badge} unread` : undefined}
                    aria-current={active ? "page" : undefined}
                    className={`group relative flex h-9 items-center rounded-md text-[13px] font-medium no-underline transition-colors hover:no-underline ${
                      sidebarCollapsed ? "justify-center px-2" : "gap-2.5 px-2.5"
                    } ${
                      active
                        ? "bg-white/[0.09] text-white"
                        : "text-white/60 hover:bg-white/[0.05] hover:text-white"
                    }`}
                  >
                    {active ? <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r bg-emerald-400" aria-hidden /> : null}
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center ${active ? "text-emerald-300" : "text-white/55 group-hover:text-white/85"}`}>
                      {pending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <item.Icon className="h-4 w-4" />
                      )}
                    </span>
                    {!sidebarCollapsed ? <span className="flex-1 truncate">{item.label}</span> : null}
                    {deskTag && !sidebarCollapsed ? (
                      <span className="shrink-0 rounded bg-amber-400 px-1.5 text-[10px] font-bold leading-[18px] text-emerald-950">
                        {deskTag}
                      </span>
                    ) : null}
                    {badge ? (
                      sidebarCollapsed ? (
                        <span className="absolute right-1.5 top-1 grid min-w-[1.05rem] place-items-center rounded bg-amber-400 px-1 text-[10px] font-bold leading-[1.05rem] text-emerald-950 ring-2 ring-[#0b2420]" aria-hidden>
                          {badge}
                        </span>
                      ) : (
                        <span
                          className="grid min-w-[1.35rem] shrink-0 place-items-center rounded bg-amber-400 px-1.5 text-[11px] font-bold leading-5 text-emerald-950"
                          aria-hidden
                        >
                          {badge}
                        </span>
                      )
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-0 border-t border-solid border-white/10 p-2">
        <WorkspaceSwitcher
          currentWorkspace="SALES"
          variant="sales-sidebar"
          collapsed={sidebarCollapsed}
          onSwitchStart={(_workspace, destination) => setNavigation({ href: destination, label: "NoLSAF Dashboard" })}
          onSwitchError={() => setNavigation(null)}
        />
        <button
          type="button"
          onClick={toggleCollapsed}
          className={`mt-1 hidden h-8 w-full appearance-none items-center rounded-md border-0 bg-transparent text-[12px] font-medium text-white/50 [font-family:inherit] hover:bg-white/[0.05] hover:text-white lg:flex ${
            sidebarCollapsed ? "justify-center" : "justify-between px-2.5"
          }`}
          aria-label={sidebarCollapsed ? "Expand Sales sidebar" : "Collapse Sales sidebar"}
        >
          {!sidebarCollapsed ? "Collapse sidebar" : null}
          {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>
    </aside>
  );

  return (
    <div
      id="sales-workspace"
      className="flex h-dvh min-h-[36rem] min-w-0 overflow-hidden bg-neutral-100"
      onClickCapture={handleWorkspaceNavigation}
      aria-busy={navigation ? "true" : undefined}
    >
      <style>{`
        #sales-workspace,
        #sales-workspace *,
        #sales-workspace *::before,
        #sales-workspace *::after {
          box-sizing: border-box;
        }
        /* Tailwind preflight is off app-wide, so utility classes here were
           fighting browser defaults: "border" drew nothing (no border-style),
           "border-t border-solid" drew all four sides, and headings, paragraphs
           and <dd> kept their UA margins and indents. This is the relevant
           slice of preflight, scoped to the sales workspace. :where() keeps it
           at zero specificity, so every utility class still wins. */
        @layer base {
          /* Inside the base layer on purpose: Tailwind 4 puts utilities in a
             cascade layer, and unlayered CSS beats every layer whatever its
             specificity. Unlayered, these rules erased all bg-* on buttons
             and all border-* on fields across the sales workspace. */
          :where(#sales-workspace) *,
          :where(#sales-workspace) *::before,
          :where(#sales-workspace) *::after {
            border-width: 0;
            border-style: solid;
            border-color: #e2e8f0;
          }
          :where(#sales-workspace) :where(h1, h2, h3, h4, h5, h6, p, dl, dd, figure, blockquote, pre) {
            margin: 0;
          }
          /* Only buttons that bring no background of their own: a button with
             any bg-* class is never touched, whatever the cascade does. */
          :where(#sales-workspace) :where(button, [type="button"], [type="submit"], [type="reset"]):where(:not([class*="bg-"])) {
            background-color: transparent;
            background-image: none;
          }
          :where(#sales-workspace) :where(button, input, select, textarea) {
            font: inherit;
          }
        }
      `}</style>
      <div className="hidden shrink-0 p-3 lg:block">{renderSidebar(collapsed)}</div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-[10000] lg:hidden">
          <button
            type="button"
            aria-label="Close Sales navigation"
            className="absolute inset-0 border-0 bg-neutral-950/45 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative h-full w-[17.5rem] p-3">
            {renderSidebar(false)}
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="absolute right-6 top-6 flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/10 text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="mx-3 mt-3 shrink-0 overflow-hidden rounded-lg border border-solid border-neutral-200 bg-white">
          <div className="mx-auto flex min-h-[4rem] max-w-[1600px] items-center gap-3 px-3 sm:px-4">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-700 lg:hidden"
              aria-label="Open Sales navigation"
            >
              <Menu className="h-5 w-5" />
            </button>

            <LevelRingAvatar name={me.partner.name} avatarUrl={me.partner.avatarUrl} progress={me.level.next ? me.level.next.progress : null} status={me.partner.status} />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="m-0 truncate text-[15px] font-bold text-neutral-950">{me.partner.name || "Sales partner"}</p>
                <AgentCodeTag code={me.partner.agentCode} />
                {isTeamLead ? (
                  <span className="hidden items-center gap-1 rounded-md bg-[#f5c451] px-1.5 py-0.5 text-[11px] font-bold text-[#4a3205] sm:inline-flex">
                    <Star className="h-3 w-3" aria-hidden /> Team lead
                  </span>
                ) : null}
                {topTeamMonth ? (
                  <span
                    className="hidden items-center gap-1 rounded-md border border-solid border-[#f5c451] bg-[#fffbeb] px-1.5 py-0.5 text-[11px] font-bold text-[#4a3205] md:inline-flex"
                    title={`Your team finished first in ${monthLabel(topTeamMonth)}`}
                  >
                    <Trophy className="h-3 w-3" aria-hidden /> Top team · {monthLabel(topTeamMonth)}
                  </span>
                ) : null}
              </div>
              <p className="mb-0 mt-0.5 truncate text-[12px] text-neutral-500">
                <span className="font-semibold text-neutral-700">{me.level.benefits.badge}</span>
                {me.level.next ? (
                  <span className="text-[#02665e]" title={`TSh ${shortTzs(me.level.next.remainingRevenue)} more revenue to reach ${me.level.next.badge}`}>
                    {" · "}{Math.round(me.level.next.progress * 100)}% to {me.level.next.badge}
                  </span>
                ) : null}
                <span className="hidden sm:inline">{me.partner.region ? ` · ${me.partner.region}` : ""}</span>
              </p>
            </div>

            {(() => {
              // Standing and agreement in one chip. Calm green while all is well,
              // amber in the last 30 days or when not active, red once ended.
              const active = String(me.partner.status).toUpperCase() === "ACTIVE";
              const days = contract ? contract.daysRemaining : null;
              const tone = days !== null && days <= 0 ? "bg-rose-50 text-rose-800"
                : !active || (days !== null && days <= 30) ? "bg-amber-50 text-amber-800"
                : "bg-[#e8f4ef] text-[#07574f]";
              const label = days === null ? codeLabel(me.partner.status) : days <= 0 ? "Agreement ended" : `${active ? "Active" : codeLabel(me.partner.status)} · ${days} days`;
              return (
                <span className={`hidden shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold sm:inline-flex ${tone}`}
                  title={contract ? `Agreement runs until ${new Date(contract.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" })}` : undefined}>
                  <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />{label}
                </span>
              );
            })()}

            <Link
              href="/sales/notifications"
              className="relative grid h-9 w-9 shrink-0 place-items-center rounded-md border border-solid border-neutral-200 bg-white text-neutral-600 no-underline hover:bg-neutral-50 hover:text-neutral-900 hover:no-underline"
              aria-label={unreadCount > 0 ? `Sales notifications, ${unreadLabel} unread` : "Sales notifications"}
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 ? (
                <span className="absolute -right-1.5 -top-1.5 grid min-w-[1.25rem] place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-5 text-white ring-2 ring-white" aria-hidden>
                  {unreadLabel}
                </span>
              ) : null}
            </Link>
          </div>
        </header>

        <main className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5">
          <div className="relative mx-auto w-full max-w-[1600px]">
            <Suspense fallback={<SalesShellContentSkeleton />}>{children}</Suspense>
            {navigation ? (
              <div
                className="pointer-events-none absolute inset-0 z-30 bg-neutral-100/95 backdrop-blur-[2px]"
                role="status"
                aria-live="polite"
              >
                <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-emerald-100">
                  <span className="block h-full w-1/3 animate-[pulse_0.8s_ease-in-out_infinite] bg-emerald-500" />
                </div>
                <div className="mb-5 flex items-center gap-3 rounded-2xl border border-emerald-100 bg-white px-4 py-3 shadow-sm">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-50 text-emerald-700">
                    <Loader2 className="h-4 w-4 animate-spin" />
                  </span>
                  <div>
                    <p className="m-0 text-sm font-bold text-neutral-900">Opening {navigation.label}…</p>
                    <p className="mb-0 mt-0.5 text-xs text-neutral-500">Your Sales workspace will stay in place.</p>
                  </div>
                </div>
                <SalesShellContentSkeleton />
              </div>
            ) : null}
          </div>
        </main>
        <SalesOperationalFooter />
      </div>
    </div>
  );
}
