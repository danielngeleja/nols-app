"use client";
import WorkspaceTransition from "@/components/admin/WorkspaceTransition";
import "@/styles/globals.css";
import "@/styles/admin-soft-ui.css";
import { useState, useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import AdminSiteHeader from "@/components/AdminSiteHeader";
import AdminNav from "@/components/AdminSidebar";
import LayoutFrame from "@/components/LayoutFrame";
import AdminNotificationListener from "@/components/AdminNotificationListener";
import AdminReconcileAlertCard from "@/components/AdminReconcileAlertCard";
import AdminOperationalFooter from "@/components/AdminOperationalFooter";
import FinanceGrantPanel from "@/components/FinanceGrantPanel";
export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // The slim menu opens over the page while the mouse rests on it.
  const [floating, setFloating] = useState(false);
  const restRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(restRef.current), []);
  const mainRef = useRef<HTMLDivElement | null>(null);
  const sidebarRef = useRef<HTMLDivElement | null>(null);
  const syncingRef = useRef(false);

  // Listen for global toggle events dispatched from the header to control sidebar
  useEffect(() => {
    const handler = () => setSidebarOpen((v) => !v);
    window.addEventListener("toggle-admin-sidebar", handler as EventListener);
    return () => window.removeEventListener("toggle-admin-sidebar", handler as EventListener);
  }, []);

  // On a phone the menu covers the page, so choosing a page closes it.
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) setSidebarOpen(false);
  }, [pathname]);

  // One-way scroll sync: scrolling the main content should also scroll the sidebar.
  // Scrolling the sidebar should NOT affect the main content.
  useEffect(() => {
    const mainEl = mainRef.current;
    const sideEl = sidebarRef.current;
    if (!mainEl || !sideEl) return;

    const onMainScroll = () => {
      // Only sync when sidebar is visible on md+ screens
      const isVisible = sidebarOpen && window.matchMedia('(min-width: 768px)').matches;
      if (!isVisible) return;
      if (syncingRef.current) return;
      syncingRef.current = true;
      try {
        sideEl.scrollTop = mainEl.scrollTop;
      } finally {
        syncingRef.current = false;
      }
    };

    mainEl.addEventListener('scroll', onMainScroll, { passive: true });
    return () => {
      mainEl.removeEventListener('scroll', onMainScroll as EventListener);
    };
  }, [sidebarOpen]);

  // Disbursements is a self-contained operational workspace (batch security
  // review, authorize, reconcile). It owns its own navigation and chrome —
  // same pattern as /owner/nrms — and deliberately hides the standard admin
  // sidebar/header until the user exits back to /admin/home.
  // Expenses (ledger, payroll, statutory settings) is the same kind of
  // self-contained finance workspace with its own sidebar and exit.
  // Sales (partners, teams, their payouts) is the same kind of workspace.
  // Event hire (venues, date requests, bookings, deposits, payouts) too.
  // Goals and Route (company goals, monthly seals, the printed pack) too.
  // Security Centre (incidents, accounts at risk, sessions, rules) too.
  if (pathname.startsWith("/admin/disbursements") || pathname.startsWith("/admin/expenses") || pathname.startsWith("/admin/sales") || pathname === "/admin/event-hire" || pathname.startsWith("/admin/event-hire/") || pathname === "/admin/goals" || pathname.startsWith("/admin/goals/") || pathname === "/admin/security" || pathname.startsWith("/admin/security/")) {
    return <div className="min-h-screen min-w-0 bg-neutral-100"><WorkspaceTransition />{children}</div>;
  }

  return (
    <div className="admin-soft-ui min-h-screen flex flex-col bg-neutral-100">
      <WorkspaceTransition />
      <AdminNotificationListener />
      <AdminReconcileAlertCard />
      {/* Fixed, one row. The 4.5rem offsets below are measured against it (see AdminSiteHeader). */}
      <AdminSiteHeader />
      {/* Keep the verification modal available globally without adding a banner to every admin page. */}
      <FinanceGrantPanel showTrigger={false} />

      {/* Mobile sidebar drawer */}
      <div className={`md:hidden fixed inset-0 z-[70] ${sidebarOpen ? "pointer-events-auto" : "pointer-events-none"}`} aria-hidden={!sidebarOpen}>
        <div
          className={`absolute inset-0 bg-black/30 transition-opacity duration-200 ${sidebarOpen ? "opacity-100" : "opacity-0"}`}
          onClick={() => setSidebarOpen(false)}
        />
        <aside
          className={`absolute left-3 top-3 bottom-3 w-60 max-w-[85vw] bg-[#063f3a] text-white border border-solid border-[#1d5b53] rounded-lg overflow-hidden shadow-[0_14px_34px_rgba(8,47,42,0.18)] transition-transform duration-300 ease-out ${sidebarOpen ? "translate-x-0" : "-translate-x-[110%]"}`}
        >
          <AdminNav />
        </aside>
      </div>

      {/* Centered container so LayoutFrame spans both sidebar and content (like Owner) */}
      <div className="flex-1 w-full overflow-hidden">
        <div className="public-container relative h-full">
          {/* Content frame/markers */}
          <LayoutFrame heightVariant="sm" topVariant="sm" colorVariant="muted" variant="solid" box />

          {/* Sidebar inside the frame container on md+; collapsed shows icons only */}
          <aside
            ref={sidebarRef}
            onPointerEnter={(e) => {
              if (sidebarOpen || e.pointerType !== "mouse") return;
              restRef.current = window.setTimeout(() => setFloating(true), 160);
            }}
            onPointerLeave={() => { window.clearTimeout(restRef.current); setFloating(false); }}
            // No left value on purpose: the menu then starts at the container's own content edge, which is
            // where the top bar starts, at every screen width.
            className={`absolute top-[4.5rem] z-30 box-border hidden h-[calc(100vh-5.25rem)] overflow-hidden rounded-lg border border-solid border-[#1d5b53] bg-[#063f3a] text-white transition-[width,box-shadow] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] md:block ${sidebarOpen || floating ? "w-[200px]" : "w-[52px]"} ${floating && !sidebarOpen ? "shadow-[0_18px_40px_rgba(4,34,30,0.35)]" : ""}`}
          >
            <AdminNav slim={!sidebarOpen && !floating} floating={floating && !sidebarOpen} />
          </aside>

          {/* Main content: match Owner spacing and styling (no extra border/bg) */}
          <div className={`min-w-0 max-w-full overflow-x-hidden pt-[4.5rem] transition-all duration-300 ease-in-out ${sidebarOpen ? 'md:ml-[212px]' : 'md:ml-16'}`}>
            <div className="admin-workspace-surface box-border relative flex h-[calc(100vh-4.5rem)] w-full min-w-0 max-w-full flex-col overflow-hidden">
              <div ref={mainRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
                <main className="min-w-0 overflow-x-hidden">
                  <div className="w-full min-w-0 overflow-x-hidden">
                    {/* One shared gutter and sizing model for every admin page, the
                        same as the NRMS shell's <main className="p-3 sm:p-5">.
                        Pages should not add their own outer padding or max-width. */}
                    <div className="admin-workspace mx-auto w-full min-w-0 overflow-x-hidden p-3 sm:p-5">
                      {children}
                    </div>
                  </div>
                </main>
              </div>
              <AdminOperationalFooter />
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
