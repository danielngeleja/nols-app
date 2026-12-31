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
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Check, Copy, FileSignature, Loader2, Menu, Star, Trophy, X } from "lucide-react";
import { useSalesWorkspace } from "@/components/sales/SalesWorkspaceContext";

/** "2026-10" as "Oct 2026". */
function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  if (!y || !m) return key;
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}
import apiClient from "@/lib/apiClient";
import { useSocket } from "@/hooks/useSocket";
import WorkspaceMenu from "@/components/WorkspaceMenu";
import { useSalesAccess } from "@/hooks/useSalesAccess";
import { pagesOf, salesMenu } from "@/lib/salesMenu";
import WorkspaceSwitcher from "@/components/WorkspaceSwitcher";
import WorkspaceFooter from "@/components/WorkspaceFooter";
export type { SalesMe } from "@/components/sales/SalesWorkspaceContext";

const HIRE = process.env.NEXT_PUBLIC_EVENT_HIRE_REQUESTS_ENABLED === "true", SLIM = "sales-sidebar-collapsed";
/** Kept between pages, since every sales page draws its own shell. */
let slimNow = false, unreadNow = 0;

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

export default function SalesShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { me, loading, denied } = useSalesWorkspace();
  const { socket } = useSocket(undefined, { enabled: Boolean(me), joinDriverRoom: false });
  const [navigation, setNavigation] = useState<{ href: string; label: string } | null>(null);
  const [collapsed, setCollapsed] = useState(slimNow);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(unreadNow);
  // Sections appear only for those who have them; the server enforces it on every request.
  const { access, refresh: refreshAccess } = useSalesAccess(me?.partner.agentCode);
  const { isTeamLead, topTeamMonth } = access;
  const sections = useMemo(() => salesMenu(access, unreadCount, HIRE), [access, unreadCount]);

  // Unread count for the Notifications badges: refreshed on every page change,
  // once a minute, and at once when the notifications page marks one read.
  const refreshUnread = useCallback(async () => {
    try {
      const response = await apiClient.get("/api/sales/notifications", { params: { tab: "unread", page: 1, pageSize: 1 } });
      unreadNow = Math.max(0, Number(response.data?.totalUnread || 0));
      setUnreadCount(unreadNow);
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
      if (notice?.type !== "sales") return;
      refresh();
      // It may be a home to find, or a section just granted.
      void refreshAccess(true);
    };
    socket.on("connect", refresh);
    socket.on("notification:new", onNotification);
    return () => {
      socket.off("connect", refresh);
      socket.off("notification:new", onNotification);
    };
  }, [socket, refreshUnread, refreshAccess]);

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
      slimNow = localStorage.getItem(SLIM) === "1";
      setCollapsed(slimNow);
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
      slimNow = next;
      try {
        localStorage.setItem(SLIM, next ? "1" : "0");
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

      const destination = pagesOf(sections).find(({ href: page }) => nextPath === page || (page !== "/sales" && nextPath.startsWith(`${page}/`)));
      setNavigation({
        href: nextPath,
        label: destination?.label || "Sales page",
      });
    },
    [pathname, sections],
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
  const menu = (beside: boolean) => (
    <WorkspaceMenu name="Sales" note="Partner workspace" root="/sales" sections={sections} waitingAt={{}} slim={beside && collapsed} onToggle={beside ? toggleCollapsed : undefined}
      exit={<WorkspaceSwitcher currentWorkspace="SALES" variant="sales-sidebar" onSwitchStart={(_workspace, destination) => setNavigation({ href: destination, label: "NoLSAF Dashboard" })} onSwitchError={() => setNavigation(null)} />} />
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
      {menu(true)}

      {mobileOpen ? (
        <div className="fixed inset-0 z-[10000] lg:hidden">
          <button
            type="button"
            aria-label="Close Sales navigation"
            className="absolute inset-0 border-0 bg-neutral-950/45"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative h-full w-[17rem] max-w-[88vw] p-3">
            {menu(false)}
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="absolute right-6 top-6 grid h-8 w-8 place-items-center rounded-md border-0 bg-white/10 p-0 text-white"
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
        <WorkspaceFooter label="Sales workspace resources" page={{ href: "/sales/contract", label: "Contract", Icon: FileSignature }} helpHref="/sales/support" />
      </div>
    </div>
  );
}
