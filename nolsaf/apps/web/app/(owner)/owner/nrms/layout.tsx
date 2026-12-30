"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  DoorOpen,
  FileText,
  Handshake,
  Loader2,
  LogOut,
  Menu,
  MessageSquareText,
  Radar,
  ShoppingBasket,
  TrendingUp,
  SlidersHorizontal,
  UsersRound,
  X,
} from "lucide-react";
import apiClient from "@/lib/apiClient";
import { useSocket } from "@/hooks/useSocket";
import { NrmsProvider, useNrms, propertyTrialDaysLeft } from "./_components/NrmsProvider";
import { NrmsAccessRoleProvider } from "./_components/NrmsAccessRole";
import NrmsActivationScreen from "./_components/NrmsActivationScreen";
import { useWorkspaceCrossing } from "@/components/WorkspaceCrossing";
import NrmsFrozenNotice from "./_components/NrmsFrozenNotice";
import NrmsPropertyGate from "./_components/NrmsPropertyGate";
import FiscalAlertBanner from "./_components/FiscalAlertBanner";
import NrmsOperationalFooter from "./_components/NrmsOperationalFooter";
import NrmsBillingAttention from "./_components/NrmsBillingAttention";
import ModalFrame from "./_components/NrmsModalFrame";
import NrmsSidebar from "./_components/NrmsSidebar";
import { homeNavPresentation, ordersNavPresentation, roleCanSee, type NrmsAttentionSnapshot } from "./_components/nrmsNav";

const PRIMARY_TABS = [
  { href: "/owner/nrms", label: "Front desk", icon: DoorOpen, exact: true },
  { href: "/owner/nrms/reservations", label: "Reservations", icon: ClipboardList },
  { href: "/owner/nrms/orders", label: "Orders", icon: ShoppingBasket },
  { href: "/owner/nrms/sales-channels", label: "Sales channels", icon: Radar },
  { href: "/owner/nrms/performance", label: "Performance", icon: TrendingUp },
  { href: "/owner/nrms/analytics", label: "Revenue", icon: BarChart3 },
  { href: "/owner/nrms/reports", label: "Reports", icon: FileText },
];

/**
 * The tab row is the workspace's own top level, so it has to name the screens
 * the reader actually works in. Filtering the owner's operations spine down to
 * what a sales executive may open left exactly one tab sitting alone, which is
 * why their home page had grown a strip of shortcuts of its own. These are
 * those shortcuts, in the place a top level destination belongs.
 */
const SALES_TABS = [
  { href: "/owner/nrms", label: "Sales desk", icon: TrendingUp, exact: true },
  { href: "/owner/nrms/inquiries", label: "Inquiries", icon: MessageSquareText },
  { href: "/owner/nrms/reservations", label: "Reservations", icon: ClipboardList },
  { href: "/owner/nrms/groups", label: "Group blocks", icon: UsersRound },
  { href: "/owner/nrms/agents", label: "Travel agents", icon: Handshake },
  { href: "/owner/nrms/calendar", label: "Availability", icon: CalendarDays },
  { href: "/owner/nrms/sales-rates", label: "Rate proposals", icon: SlidersHorizontal },
  { href: "/owner/nrms/controls?section=guest", label: "Messaging", icon: MessageSquareText },
  { href: "/owner/nrms/sales-performance", label: "My production", icon: BarChart3 },
];

function isActive(pathname: string, item: { href: string; exact?: boolean }) {
  const path = item.href.split("?")[0]!;
  return item.exact ? pathname === path : pathname.startsWith(path);
}

function PropertyActivationGate() {
  const { selectedProperty, activateProperty } = useNrms();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (!selectedProperty) return null;

  const activate = async () => {
    setBusy(true);
    setMessage(null);
    const result = await activateProperty(selectedProperty.id);
    if (!result.ok) setMessage(result.message || "Property activation failed");
    setBusy(false);
  };

  return (
    <section className="mx-auto mt-10 max-w-3xl rounded-lg border border-neutral-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-11 w-11 items-center justify-center rounded-md bg-emerald-50 text-emerald-700"><Building2 className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-lg font-bold text-neutral-950">Activate NRMS for {selectedProperty.title}</h2>
          <p className="mb-0 mt-1 text-sm text-neutral-500">Operational tools are isolated per property and require activation.</p>
        </div>
        <button type="button" onClick={activate} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-md border-0 bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {busy ? "Activating…" : "Activate property"}
        </button>
      </div>
      {message && <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{message}</div>}
    </section>
  );
}

function NrmsShell({ children }: { children: ReactNode }) {
  const { loading, error, entitled, restriction, properties, selectedPropertyId, selectedProperty, usagePolicy, setSelectedPropertyId, refresh } = useNrms();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const paymentsHome = pathname === "/owner/nrms/payments" && !searchParams.has("property");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Hotel clock in the header: the desk always sees Tanzania time, whatever the device says.
  // Starts empty: the server's time would never match the browser's at hydration (React error 418).
  const [clock, setClock] = useState<Date | null>(null);
  useEffect(() => {
    setClock(new Date());
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const [pendingWorkspaceChange, setPendingWorkspaceChange] = useState<{ kind: "PROPERTY"; propertyId: number; propertyTitle: string } | { kind: "EXIT" } | null>(null);
  const [sidebarOutlets, setSidebarOutlets] = useState<Array<{ id: number; name: string; type: string }>>([]);
  const [globalFreeze, setGlobalFreeze] = useState<{ referenceCode?: string | null; reason?: string | null } | null>(null);
  const [attention, setAttention] = useState<NrmsAttentionSnapshot | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const prevAttentionTotalRef = useRef<number | null>(null);
  const { socket: attentionSocket } = useSocket(undefined, { enabled: Boolean(selectedPropertyId), joinDriverRoom: false });
  const daysLeft = propertyTrialDaysLeft(selectedProperty);
  const realAccessRole = selectedProperty?.nrmsAccessRole ?? "OWNER";

  /**
   * Development-only sidebar preview: /owner/nrms?previewRole=SALES_EXECUTIVE
   *
   * Seeing a staff workspace otherwise means holding a real membership, because
   * nrmsAccessRole is resolved server side from NrmsStaffMembership. That is the
   * right default, but it makes checking a role's navigation slow.
   *
   * This changes NOTHING but which links this sidebar draws. Every page still
   * calls the API as the signed-in account, and the API still resolves the real
   * role, so a preview cannot reach data the account is not entitled to. It is
   * compiled out of a production build, and the banner below makes sure nobody
   * mistakes it for a real permission check.
   */
  // Two locks, not one. NODE_ENV alone would arm this in any non-production
  // build, including a staging deploy; the explicit opt-in means it exists only
  // where someone has written it into their own .env.local:
  //
  //   NEXT_PUBLIC_NRMS_ROLE_PREVIEW=true
  //
  // NEXT_PUBLIC_ values are inlined at build time, so a build made without it
  // has no branch to reach.
  const rolePreviewEnabled =
    process.env.NODE_ENV !== "production"
    && process.env.NEXT_PUBLIC_NRMS_ROLE_PREVIEW === "true";
  const previewRole = rolePreviewEnabled
    ? searchParams?.get("previewRole")?.toUpperCase() ?? null
    : null;
  const accessRole = previewRole ?? realAccessRole;
  const showPropertySelector = !paymentsHome && accessRole === "OWNER" && properties.length > 1;
  // Capabilities stay the real account's: faking them would make the sidebar
  // claim an authority the server would refuse, which is the opposite of useful.
  const accessCapabilities = previewRole ? undefined : selectedProperty?.effectiveAccess?.capabilities;
  const exitHref = accessRole === "OWNER" ? "/owner" : "/account";
  // Published to the pages below so a screen that is composed differently per
  // role (the NRMS home, which is a front desk for one role and a pipeline for
  // another) reads the same answer this sidebar drew itself from.
  const accessRoleValue = useMemo(
    () => ({ accessRole, realAccessRole, previewRole }),
    [accessRole, realAccessRole, previewRole],
  );

  // The crossing screen lifts once the workspace is ready, or has something to say.
  const { leave, report } = useWorkspaceCrossing();
  const crossingName = selectedProperty?.title ?? null;
  useEffect(() => report(!loading, crossingName), [report, loading, crossingName]);

  useEffect(() => {
    try { setCollapsed(localStorage.getItem("nrms-sidebar-collapsed") === "1"); } catch {}
  }, []);
  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    const canSeeOutletNavigation = roleCanSee("/owner/nrms/orders", accessRole, accessCapabilities) || roleCanSee("/owner/nrms/outlets", accessRole, accessCapabilities);
    if (!selectedPropertyId || !canSeeOutletNavigation) { setSidebarOutlets([]); return; }
    let active = true;
    void apiClient.get<any>(`/api/nrms/operations/property/${selectedPropertyId}/outlets`)
      .then((response) => {
        if (!active) return;
        setSidebarOutlets((response.data?.outlets ?? []).map((outlet: any) => ({ id: Number(outlet.id), name: String(outlet.name), type: String(outlet.type) })));
      })
      .catch(() => { if (active) setSidebarOutlets([]); });
    return () => { active = false; };
  }, [accessCapabilities, accessRole, selectedPropertyId]);

  useEffect(() => {
    const syncOutlets = (event: Event) => {
      const detail = (event as CustomEvent<{ propertyId: number; outlets: Array<{ id: number; name: string; type: string }> }>).detail;
      if (detail?.propertyId === selectedPropertyId) setSidebarOutlets(detail.outlets);
    };
    window.addEventListener("nrms-outlets-updated", syncOutlets);
    return () => window.removeEventListener("nrms-outlets-updated", syncOutlets);
  }, [selectedPropertyId]);

  // Any NRMS request on any page can 423 once a property is frozen mid-session
  // (reservations, orders, analytics, reports, ...). apiClient dispatches this
  // event on every such response so the shell can show one consistent notice
  // instead of each page rendering its own raw error text.
  useEffect(() => {
    const handleFrozen = (event: Event) => {
      const detail = (event as CustomEvent<{ referenceCode?: string | null; reason?: string | null }>).detail;
      setGlobalFreeze({ referenceCode: detail?.referenceCode ?? null, reason: detail?.reason ?? null });
    };
    window.addEventListener("nrms-property-frozen", handleFrozen);
    return () => window.removeEventListener("nrms-property-frozen", handleFrozen);
  }, []);
  // Switching to a different property (via the sidebar/topbar switcher) should
  // drop the frozen overlay so that property's own pages get a fresh chance to load.
  useEffect(() => { setGlobalFreeze(null); }, [selectedPropertyId]);

  // Browsers block audio until the user interacts, so build/resume the context on
  // the first pointer gesture. Until then arrivals still pulse the badge silently.
  useEffect(() => {
    const unlock = () => {
      try {
        if (!audioRef.current) audioRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
        void audioRef.current?.resume?.();
      } catch { /* audio unavailable; the visual badge still rings */ }
    };
    window.addEventListener("pointerdown", unlock, { once: false });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  const chime = useCallback(() => {
    const ctx = audioRef.current;
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [880, 1320].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        const at = now + i * 0.16;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.14, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.15);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(at); osc.stop(at + 0.16);
      });
    } catch { /* ignore playback errors */ }
  }, []);

  // One request carries every active queue the caller is allowed to see. Page
  // mutations and live inquiry events refresh it immediately; one visible-tab
  // request per minute is the fallback for work arriving through other systems.
  useEffect(() => {
    if (!selectedPropertyId) {
      setAttention(null);
      prevAttentionTotalRef.current = null;
      return;
    }
    let active = true;
    let debounceId: ReturnType<typeof setTimeout> | null = null;
    const fetchAttention = async (fresh = false) => {
      if (document.visibilityState === "hidden" && !fresh) return;
      try {
        const response = await apiClient.get<NrmsAttentionSnapshot>(`/api/nrms/operations/property/${selectedPropertyId}/attention`, {
          params: fresh ? { fresh: 1 } : undefined,
        });
        if (!active) return;
        const next = response.data;
        setAttention(next);
        const activeTotal = next.frontDesk.total + next.inquiries.total + next.groups.total + next.housekeeping.total
          + next.orders.placedRoom + next.orders.openTable + next.stock.total + next.agents.total
          + next.rateProposals.total + next.channels.total + next.finance.total + next.payments.total;
        if (prevAttentionTotalRef.current !== null && activeTotal > prevAttentionTotalRef.current) chime();
        prevAttentionTotalRef.current = activeTotal;
      } catch { /* transient; keep the last known snapshot */ }
    };
    const queueFreshFetch = () => {
      if (debounceId) clearTimeout(debounceId);
      debounceId = setTimeout(() => void fetchAttention(true), 350);
    };
    const handleVisibility = () => { if (document.visibilityState === "visible") void fetchAttention(); };
    const handleInboxUpdate = (payload?: { propertyId?: number }) => {
      if (!payload?.propertyId || Number(payload.propertyId) === selectedPropertyId) queueFreshFetch();
    };

    void fetchAttention();
    const intervalId = setInterval(() => void fetchAttention(), 60_000);
    window.addEventListener("nrms-attention-refresh", queueFreshFetch);
    document.addEventListener("visibilitychange", handleVisibility);
    attentionSocket?.on("nrms:inbox:update", handleInboxUpdate);
    // Agent actions arrive through the owner's ordinary notification channel.
    // Refresh immediately so Travel agents behaves like Group reservations
    // instead of waiting for the one-minute fallback poll.
    attentionSocket?.on("notification:new", queueFreshFetch);
    return () => {
      active = false;
      clearInterval(intervalId);
      if (debounceId) clearTimeout(debounceId);
      window.removeEventListener("nrms-attention-refresh", queueFreshFetch);
      document.removeEventListener("visibilitychange", handleVisibility);
      attentionSocket?.off("nrms:inbox:update", handleInboxUpdate);
      attentionSocket?.off("notification:new", queueFreshFetch);
    };
  }, [attentionSocket, selectedPropertyId, accessRole, chime]);

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current;
      try { localStorage.setItem("nrms-sidebar-collapsed", next ? "1" : "0"); } catch {}
      return next;
    });
  };

  // The crossing screen (WorkspaceCrossing) covers this until the data is here.
  if (loading) return null;
  if (error) {
    const frozen = error.includes("temporarily frozen by an administrator");
    if (frozen) {
      return (
        <div className="min-h-screen bg-neutral-50">
          <NrmsFrozenNotice propertyTitle={selectedProperty?.title} referenceCode={globalFreeze?.referenceCode ?? selectedProperty?.restriction?.referenceCode} reason={globalFreeze?.reason ?? selectedProperty?.restriction?.reason} loading={loading} onRefresh={() => void refresh()} />
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-neutral-50">
        <NrmsFrozenNotice variant="error" loading={loading} onRefresh={() => void refresh()} />
      </div>
    );
  }
  if (!entitled && restriction) {
    return <NrmsFrozenNotice scope="enrollment" referenceCode={restriction.referenceCode} reason={restriction.reason} loading={loading} onRefresh={() => void refresh()} />;
  }
  // NRMS is part and parcel of the Marketplace. Nothing below this point should
  // be reachable without an admin-approved listing, regardless of enrollment state.
  // This is specifically an ownership gate: assigned staff inherit access from
  // the approved property behind their active membership and must not be asked
  // to own a separate approved property themselves. The API still validates the
  // assigned property's approval and operational state on every request.
  const showPropertyGate = accessRole === "OWNER" && !properties.some((p) => p.status === "APPROVED");

  if (!showPropertyGate && !entitled) return <NrmsActivationScreen />;

  const selectedPropertyFrozen = selectedProperty?.nrmsPaygAccount?.status === "FROZEN";
  if (!showPropertyGate && (globalFreeze || selectedPropertyFrozen)) {
    return (
      <div className="min-h-screen bg-neutral-50">
        <NrmsFrozenNotice
          propertyTitle={selectedProperty?.title}
          referenceCode={globalFreeze?.referenceCode ?? selectedProperty?.restriction?.referenceCode}
          reason={globalFreeze?.reason ?? selectedProperty?.restriction?.reason}
          loading={loading}
          onRefresh={() => void refresh()}
        />
      </div>
    );
  }

  const propertyNeedsActivation = Boolean(accessRole === "OWNER" && selectedProperty && !selectedProperty.nrmsActivatedAt && !pathname.startsWith("/owner/nrms/rooms") && !pathname.startsWith("/owner/nrms/help") && !pathname.startsWith("/owner/nrms/policy") && !pathname.startsWith("/owner/nrms/payments"));

  // The workspace introduces itself by what the person does, not by the product.
  const roleSubtitle = accessRole === "BAR" ? "Bar service"
    : accessRole === "RESTAURANT" ? "Restaurant service"
    : accessRole === "SALES_EXECUTIVE" ? "Sales workspace"
    : accessRole === "FRONT_DESK" ? "Front desk"
    : accessRole === "OUTLET_SUPERVISOR" ? "Outlet operations"
    : accessRole === "STOREKEEPER" ? "Store and stock"
    : accessRole === "MANAGER" ? "Hotel management"
    : "Room management";

  const sidebar = (floats: boolean) => (
    <NrmsSidebar
      role={accessRole}
      capabilities={accessCapabilities}
      subtitle={roleSubtitle}
      attention={attention}
      outlets={sidebarOutlets}
      slim={floats && collapsed}
      onToggle={floats ? toggleCollapsed : undefined}
      onExit={() => setPendingWorkspaceChange({ kind: "EXIT" })}
    />
  );

  return (
    <div className="flex h-screen min-h-[36rem] min-w-0 overflow-hidden bg-neutral-100">
      {sidebar(true)}

      {mobileOpen && (
        <div className="fixed inset-0 z-[10000] lg:hidden">
          <button type="button" aria-label="Close NRMS navigation" className="absolute inset-0 border-0 bg-neutral-950/45 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <div className="relative box-border h-full w-[min(17rem,calc(100vw-3rem))] p-3">{sidebar(false)}<button type="button" onClick={() => setMobileOpen(false)} aria-label="Close navigation" className="absolute right-6 top-6 flex h-9 w-9 items-center justify-center rounded-md border border-white/10 bg-white/10 text-white"><X className="h-4 w-4" /></button></div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="mx-3 mt-3 shrink-0 overflow-hidden rounded-lg border border-solid border-slate-200 bg-white shadow-[0_14px_35px_-30px_rgba(15,23,42,0.45)]">
          <div className="flex min-h-[4.5rem] items-center gap-3 px-3 pt-3 sm:px-5">
            <button type="button" onClick={() => setMobileOpen(true)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-solid border-slate-200 bg-white text-slate-700 lg:hidden" aria-label="Open NRMS navigation"><Menu className="h-5 w-5" /></button>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <p className="m-0 truncate text-[15px] font-bold tracking-[-0.01em] text-slate-900">{paymentsHome ? "NoLSAF Payments" : selectedProperty?.title ?? "NRMS property"}</p>
                {!paymentsHome && daysLeft != null && <span className="shrink-0 rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-inset ring-amber-200">{daysLeft} days trial</span>}
              </div>
              {/* The subtitle names the workspace the reader is actually in.
                  "Live property operations" was written for the owner and read
                  as boilerplate to everyone else, including a sales executive
                  who runs no operations at all. */}
              <p className="m-0 mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-slate-500">
                {!paymentsHome && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />}
                <span className="truncate">{paymentsHome ? "Payment onboarding across your properties" : accessRole === "OWNER" ? "Live property operations" : roleSubtitle}</span>
                {clock && (
                  <>
                    <span className="hidden shrink-0 text-slate-300 sm:inline" aria-hidden>·</span>
                    <span className="hidden shrink-0 tabular-nums sm:inline">
                      {clock.toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam", weekday: "short", day: "numeric", month: "short" })}, {clock.toLocaleTimeString("en-GB", { timeZone: "Africa/Dar_es_Salaam", hour: "2-digit", minute: "2-digit" })} EAT
                    </span>
                  </>
                )}
              </p>
            </div>
            {/* Only an owner with more than one property may switch. Staff are
                scoped to the property behind their assignment and must never be
                offered a way to change or see another one, so they get a static
                label, not a select. The API enforces this too; this is the UI half. */}
            {showPropertySelector ? (
              <label className="group relative hidden h-10 min-w-0 cursor-pointer items-center gap-2 rounded-md border border-solid border-slate-200 bg-white pl-3 pr-2.5 text-slate-700 transition hover:border-[#02665e]/40 hover:bg-emerald-50/40 sm:flex">
                <Building2 className="h-4 w-4 shrink-0 text-[#02665e]" />
                <span className="text-xs font-semibold">Switch property</span>
                <span className="rounded-md bg-slate-100 px-1.5 text-[10px] font-bold tabular-nums text-slate-600">{properties.length}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:text-slate-700" aria-hidden />
                {/* The native select sits invisibly on top, so the switcher keeps keyboard and screen-reader support. */}
                <select
                  value=""
                  onChange={(event) => {
                    const propertyId = Number(event.target.value);
                    const property = properties.find((candidate) => candidate.id === propertyId);
                    if (property && property.id !== selectedPropertyId) setPendingWorkspaceChange({ kind: "PROPERTY", propertyId: property.id, propertyTitle: property.title });
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  aria-label="Select NRMS property"
                >
                  <option value="">Switch property</option>
                  {properties.filter((property) => property.id !== selectedPropertyId).map((property) => <option key={property.id} value={property.id}>{property.title}</option>)}
                </select>
              </label>
            ) : null}
            {!paymentsHome && accessRole === "OWNER" && <NrmsBillingAttention property={selectedProperty} policy={usagePolicy} variant="indicator" />}
            <button type="button" onClick={() => setPendingWorkspaceChange({ kind: "EXIT" })} title={accessRole === "OWNER" ? "Return to Marketplace" : "Exit NRMS"} aria-label={accessRole === "OWNER" ? "Return to Marketplace" : "Exit NRMS"} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-solid border-slate-200 bg-white text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600">
              <LogOut className="h-4 w-4" />
            </button>
          </div>

          <nav className="mt-3 overflow-x-auto border-0 border-t border-solid border-slate-100 px-3 py-2 sm:px-5" aria-label="Primary NRMS operations">
            <div className="flex w-max min-w-full gap-1">
              {(accessRole === "SALES_EXECUTIVE" ? SALES_TABS : PRIMARY_TABS).filter((tab) => roleCanSee(tab.href, accessRole, accessCapabilities)).map((tab) => {
                const override = tab.href === "/owner/nrms/orders" ? ordersNavPresentation(accessRole)
                  : tab.href === "/owner/nrms" ? homeNavPresentation(accessRole)
                  : null;
                const Icon = override?.icon ?? tab.icon;
                const active = isActive(pathname, tab);
                // Live workload on the tab itself, so the desk sees it without opening the sidebar.
                const tabBadge = tab.href === "/owner/nrms" ? attention?.frontDesk.total ?? 0
                  : tab.href === "/owner/nrms/orders" ? attention?.orders.placedRoom ?? 0
                  : 0;
                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md px-3.5 text-xs font-bold no-underline transition hover:no-underline ${active ? "bg-emerald-50 text-[#02665e] ring-1 ring-inset ring-emerald-200/70" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"}`}
                  >
                    <Icon className={`h-4 w-4 ${active ? "text-[#02665e]" : "text-slate-400"}`} />
                    {override?.label ?? tab.label}
                    {tabBadge > 0 && (
                      <span className={`min-w-[18px] rounded-full px-1.5 text-center text-[10px] font-bold leading-[18px] ${tab.href === "/owner/nrms/orders" ? "bg-violet-500 text-white" : "bg-rose-500 text-white"}`}>
                        {tabBadge > 99 ? "99+" : tabBadge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </nav>
        </header>

        <FiscalAlertBanner />

        <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5">
          {/* Impossible to miss on purpose: the workspace is drawn for another
              role, but every request below is still made as the signed-in
              account, so this proves layout only, never permissions. */}
          {previewRole ? (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 ring-1 ring-amber-300">
              <span className="font-bold">Previewing the {roleSubtitle}</span>
              <span className="text-amber-800">
                Layout only: which links the sidebar draws and how a role aware page arranges itself. Every request is still
                made as {realAccessRole.replace(/_/g, " ").toLowerCase()}, so the data shown and the actions allowed are
                unchanged. Development builds only.
              </span>
              <a href={pathname} className="ml-auto font-bold text-amber-900 underline">Exit preview</a>
            </div>
          ) : null}
          <NrmsAccessRoleProvider value={accessRoleValue}>
            {showPropertyGate ? null : propertyNeedsActivation ? <PropertyActivationGate /> : <>{accessRole === "OWNER" && pathname === "/owner/nrms" && <NrmsBillingAttention property={selectedProperty} policy={usagePolicy} variant="dashboard" />}{children}</>}
          </NrmsAccessRoleProvider>
        </main>
        <NrmsOperationalFooter />
      </div>

      {showPropertyGate && (
        <div className="fixed inset-0 z-[9000] flex items-center justify-center bg-neutral-950/45 p-4 backdrop-blur-sm">
          <NrmsPropertyGate loading={loading} onRefresh={() => void refresh()} />
        </div>
      )}

      {pendingWorkspaceChange && (
        <ModalFrame
          title={pendingWorkspaceChange.kind === "PROPERTY" ? "Switch property" : accessRole === "OWNER" ? "Leave NRMS" : "Exit NRMS"}
          elevated
          compact
          compactFooter
          small
          onClose={() => setPendingWorkspaceChange(null)}
          footer={
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setPendingWorkspaceChange(null)} className="inline-flex h-8 items-center justify-center rounded-lg border border-neutral-200 bg-white px-3 text-[11px] font-medium text-neutral-600 transition hover:bg-neutral-50 hover:text-neutral-900">Cancel</button>
              <button
                type="button"
                onClick={() => {
                  if (pendingWorkspaceChange.kind === "PROPERTY") {
                    setSelectedPropertyId(pendingWorkspaceChange.propertyId);
                    if (pathname === "/owner/nrms/payments" && searchParams.has("property")) router.replace(`/owner/nrms/payments?property=${pendingWorkspaceChange.propertyId}`);
                    setPendingWorkspaceChange(null);
                    return;
                  }
                  leave(accessRole === "OWNER" ? "owner" : "account");
                  router.push(exitHref);
                }}
                className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-[11px] font-semibold text-white shadow-sm transition hover:bg-emerald-800"
              >
                {pendingWorkspaceChange.kind === "PROPERTY" ? "Switch" : accessRole === "OWNER" ? "Marketplace" : "Exit"}
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          }
        >
          <p className="m-0 px-1 text-xs leading-5 text-neutral-600">
            {pendingWorkspaceChange.kind === "PROPERTY"
              ? <>Open <span className="font-medium text-neutral-900">{pendingWorkspaceChange.propertyTitle}</span>? Unsaved work in {selectedProperty?.title ?? "this property"} will be lost.</>
              : accessRole === "OWNER"
                ? <>Return to Marketplace? Unsaved work in {selectedProperty?.title ?? "this property"} will be lost.</>
                : <>Exit NRMS? Any unsaved work will be lost.</>}
          </p>
        </ModalFrame>
      )}
    </div>
  );
}

export default function NrmsLayout({ children }: { children: ReactNode }) {
  return <NrmsProvider><NrmsShell>{children}</NrmsShell></NrmsProvider>;
}
