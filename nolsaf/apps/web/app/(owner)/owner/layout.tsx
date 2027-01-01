"use client";

import "@/styles/globals.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, Clock3, LogOut, ShieldCheck } from "lucide-react";
import OwnerSiteHeader from "@/components/OwnerSiteHeader";
import WorkspaceCrossing from "@/components/WorkspaceCrossing";
import OwnerFooter from "@/components/OwnerFooter";
import OwnerSidebar from "@/components/OwnerSidebar";
import MobileOwnerNav from "@/components/MobileOwnerNav";
import apiClient, { clearAuthToken } from "@/lib/apiClient";
import { useSocket } from "@/hooks/useSocket";
import { useOwnerStayCounts } from "@/lib/useOwnerStayCounts";

/** The crossing sits above both workspaces, so it stays on screen while one frame replaces the other. */
export default function OwnerLayout({ children }: { children: ReactNode }) {
  return <WorkspaceCrossing><OwnerFrame>{children}</OwnerFrame></WorkspaceCrossing>;
}

function OwnerFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  // The slim menu opens over the page while the mouse rests on it.
  const [floating, setFloating] = useState(false);
  const restRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(restRef.current), []);
  const [unreadCount, setUnreadCount] = useState(0);
  const [supportSession, setSupportSession] = useState<{
    impersonated: boolean;
    canReturn: boolean;
    ownerEmail: string | null;
    expiresAt: number | null;
  } | null>(null);
  const [returning, setReturning] = useState(false);
  const [returnError, setReturnError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [ownerMfa, setOwnerMfa] = useState<{
    applies: boolean;
    satisfied: boolean;
    graceEndsAt: string | null;
    signInEnforced: boolean;
    setupOnly: boolean;
  } | null>(null);
  const { socket, connected } = useSocket(undefined, { enabled: !supportSession?.impersonated, joinDriverRoom: false });

  useEffect(() => {
    if (!socket) return;
    const refreshNotifications = () => window.dispatchEvent(new Event("nols:owner-notification-arrived"));
    const onNotification = (notice: { notificationKind?: string; title?: string; body?: string }) => {
      refreshNotifications();
      if (notice?.notificationKind === "long_stay_reservation_received" || notice?.notificationKind === "event_hire_request") {
        window.dispatchEvent(new CustomEvent("nols:toast", { detail: {
          type: "info", title: notice.title || "New booking update", message: notice.body, duration: 7000,
        } }));
      }
    };
    socket.on("connect", refreshNotifications);
    socket.on("notification:new", onNotification);
    return () => {
      socket.off("connect", refreshNotifications);
      socket.off("notification:new", onNotification);
    };
  }, [socket]);

  // Owner MFA policy: paid owners need a passkey or authenticator app.
  // Re-checked whenever the owner enters or leaves the passkey / 2FA settings,
  // so the banner goes away as soon as they add one there, not only after a
  // full reload (this layout stays mounted across owner pages).
  const onMfaSettings = pathname.startsWith("/owner/settings/passkeys") || pathname.startsWith("/owner/settings/2fa");
  useEffect(() => {
    let mounted = true;
    apiClient.get("/api/auth/owner-mfa/status")
      .then(({ data }) => {
        if (!mounted) return;
        if (data?.setupOnly) {
          window.location.replace("/account/secure-your-account");
          return;
        }
        setOwnerMfa(data);
      })
      .catch(() => { if (mounted) setOwnerMfa(null); });
    return () => { mounted = false; };
  }, [onMfaSettings]);

  useEffect(() => {
    let mounted = true;
    apiClient.get<{ impersonated: boolean; canReturn: boolean; ownerEmail: string | null; expiresAt: number | null }>("/api/auth/impersonation/status")
      .then(({ data }) => { if (mounted) setSupportSession(data); })
      .catch(() => { if (mounted) setSupportSession(null); });
    return () => { mounted = false; };
  }, [pathname]);

  useEffect(() => {
    if (!supportSession?.expiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    const untilWarning = supportSession.expiresAt - Date.now() - 5 * 60_000;
    const warningTimer = window.setTimeout(() => setNow(Date.now()), Math.max(0, untilWarning));
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(warningTimer);
    };
  }, [supportSession?.expiresAt]);

  const isSupportSession = Boolean(supportSession?.impersonated || supportSession?.canReturn);
  const remainingMs = supportSession?.expiresAt ? supportSession.expiresAt - now : null;
  const minutesLeft = supportSession?.expiresAt
    ? Math.max(0, Math.ceil((remainingMs ?? 0) / 60_000))
    : null;
  const urgentSupportSession = isSupportSession && (
    !supportSession?.impersonated || (remainingMs !== null && remainingMs <= 5 * 60_000)
  );
  const isNrmsPage = pathname.startsWith("/owner/nrms");
  const stays = useOwnerStayCounts(!isNrmsPage);

  async function returnToAdmin() {
    if (!supportSession?.canReturn) {
      window.location.assign("/api/auth/logout?next=/login");
      return;
    }
    setReturning(true);
    setReturnError("");
    try {
      const { data } = await apiClient.post<{ ok: boolean; redirectTo: string }>("/api/auth/impersonation/end");
      if (!data.ok || !/^\/admin\/owners(?:\/[A-Za-z0-9_-]+)?$/.test(data.redirectTo)) throw new Error("Could not restore administrator session");
      clearAuthToken();
      window.location.replace(data.redirectTo);
    } catch (error: any) {
      if (error?.response?.status === 401 || error?.response?.status === 403) {
        setSupportSession((current) => current ? { ...current, canReturn: false } : current);
        setReturnError("Your administrator session expired. Sign out to continue.");
      } else {
        setReturnError("Could not return to Admin. Please try again.");
      }
      setReturning(false);
    }
  }

  const supportBanner = isSupportSession ? (
    <section aria-label="Admin support session" className="relative z-[70] box-border w-full min-w-0 max-w-full">
      <div className={`box-border w-full min-w-0 overflow-hidden rounded-lg border shadow-[0_16px_40px_-20px_rgba(1,42,38,0.5),0_4px_14px_-7px_rgba(1,42,38,0.18)] ${urgentSupportSession ? "border-rose-300 bg-rose-50" : "border-[#b9ddd6] bg-white"}`}>
        <div className="flex min-h-[4.5rem] min-w-0 items-center gap-3 px-3 py-2.5 sm:gap-4 sm:px-4">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-md ${urgentSupportSession ? "bg-rose-100 text-rose-700" : "bg-[#e7f6f1] text-[#02665e]"}`} aria-hidden="true">
            <ShieldCheck className="h-5 w-5" strokeWidth={2.2} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <strong className={`text-sm font-bold leading-tight sm:text-base ${urgentSupportSession ? "text-rose-950" : "text-[#123c37]"}`}>
                {supportSession?.impersonated ? "Support session" : "Support session ended"}
              </strong>
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${urgentSupportSession ? "border-rose-300 bg-white/80 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                {supportSession?.impersonated ? "Read only" : "Expired"}
              </span>
            </div>
            <p className={`mt-0.5 truncate text-xs sm:text-sm ${urgentSupportSession ? "text-rose-800" : "text-slate-600"}`} title={supportSession?.ownerEmail || undefined}>
              {supportSession?.impersonated
                ? supportSession.ownerEmail ? `Viewing ${supportSession.ownerEmail}` : "Viewing the owner's workspace"
                : "Return to your administrator workspace"}
            </p>
          </div>
          {minutesLeft !== null && (
            <span className={`hidden shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ring-1 md:inline-flex ${urgentSupportSession ? "bg-white/80 text-rose-800 ring-rose-200" : "bg-slate-50 text-slate-600 ring-slate-200"}`}>
              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
              {minutesLeft > 0 ? `${minutesLeft} min left` : "Expired"}
            </span>
          )}
          <button
            type="button"
            onClick={returnToAdmin}
            disabled={returning}
            aria-label={supportSession?.canReturn ? "Return to Admin" : "Sign out of support session"}
            className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md border px-3 text-xs font-semibold text-white shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait disabled:opacity-60 sm:px-4 sm:text-sm ${urgentSupportSession ? "border-rose-700 bg-rose-700 hover:bg-rose-800 focus-visible:outline-rose-700" : "border-[#02665e] bg-[#02665e] hover:bg-[#014e49] focus-visible:outline-[#02665e]"}`}
          >
            {supportSession?.canReturn ? <ArrowLeft className="h-4 w-4" aria-hidden="true" /> : <LogOut className="h-4 w-4" aria-hidden="true" />}
            <span className="hidden sm:inline">{returning ? "Returning…" : supportSession?.canReturn ? "Return to Admin" : "Sign out"}</span>
            <span className="sm:hidden">{returning ? "Wait…" : supportSession?.canReturn ? "Return" : "Sign out"}</span>
          </button>
        </div>
        {returnError && <p role="alert" className="border-0 border-t border-solid border-rose-100 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-800">{returnError}</p>}
      </div>
    </section>
  ) : null;

  const mfaDeadline = ownerMfa?.graceEndsAt
    ? new Date(ownerMfa.graceEndsAt).toLocaleDateString("en-GB", { timeZone: "Africa/Dar_es_Salaam", day: "numeric", month: "long", year: "numeric" })
    : null;
  const mfaBanner = ownerMfa?.applies && !ownerMfa.satisfied && !supportSession?.impersonated
    && !pathname.startsWith("/owner/settings/passkeys") && !pathname.startsWith("/owner/settings/2fa") ? (
    <section aria-label="Protect your payouts" className="box-border flex w-full min-w-0 flex-wrap items-center gap-3 rounded-lg border border-solid border-amber-200 bg-amber-50 px-3 py-2.5 sm:px-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-amber-100 text-amber-800" aria-hidden="true">
        <ShieldCheck className="h-5 w-5" strokeWidth={2.2} />
      </span>
      <div className="min-w-0 flex-1">
        <strong className="block text-sm font-bold text-amber-950">Protect your payouts with a passkey</strong>
        <p className="m-0 mt-0.5 text-xs text-amber-900 sm:text-sm">
          {ownerMfa.signInEnforced
            ? "Add a passkey or an authenticator app now. A text code alone no longer opens your account."
            : `Add a passkey or an authenticator app${mfaDeadline ? ` before ${mfaDeadline}` : ""}. After that, a text code alone will not open your account, and withdrawals already need one.`}
        </p>
      </div>
      <a href="/owner/settings/passkeys" className="inline-flex h-10 shrink-0 items-center justify-center rounded-md bg-amber-900 px-4 text-xs font-semibold text-white no-underline hover:bg-amber-950 sm:text-sm">
        Add a passkey
      </a>
    </section>
  ) : null;

  useEffect(() => {
    let mounted = true;
    let latestUnreadRequest = 0;
    const refreshUnread = async () => {
      const request = ++latestUnreadRequest;
      try {
        const response = await fetch("/api/owner/notifications?tab=unread&page=1&pageSize=1", {
          credentials: "include",
        });
        if (!response.ok) return;
        const payload = await response.json();
        if (mounted && request === latestUnreadRequest) setUnreadCount(Number(payload?.totalUnread ?? payload?.total ?? 0));
      } catch {
        // Notification count is non-critical layout data.
      }
    };
    void refreshUnread();
    window.addEventListener("nols:owner-notifications-changed", refreshUnread);
    window.addEventListener("nols:owner-notification-arrived", refreshUnread);
    window.addEventListener("focus", refreshUnread);
    const interval = connected ? undefined : window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshUnread();
    }, 45_000);
    return () => {
      mounted = false;
      window.removeEventListener("nols:owner-notifications-changed", refreshUnread);
      window.removeEventListener("nols:owner-notification-arrived", refreshUnread);
      window.removeEventListener("focus", refreshUnread);
      window.clearInterval(interval);
    };
  }, [connected]);

  useEffect(() => {
    const handler = () => {
      if (window.matchMedia("(min-width: 768px)").matches) {
        setSidebarOpen((current) => !current);
      } else {
        setMobileSidebarOpen((current) => !current);
      }
    };
    window.addEventListener("toggle-owner-sidebar", handler as EventListener);
    return () => window.removeEventListener("toggle-owner-sidebar", handler as EventListener);
  }, []);

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [pathname]);

  // NRMS remains a self-contained operational workspace with its own shell.
  if (isNrmsPage) {
    return <div className="min-h-screen min-w-0 bg-neutral-100">{supportBanner && <div className="box-border w-full px-3 pb-2 pt-3">{supportBanner}</div>}{mfaBanner && <div className="box-border w-full px-3 pb-2 pt-3">{mfaBanner}</div>}{children}</div>;
  }

  return (
    <div className="owner-workspace flex h-dvh min-h-[36rem] min-w-0 flex-col overflow-hidden bg-neutral-100">
      <OwnerSiteHeader unreadMessages={unreadCount} />
      <div className="box-border w-full shrink-0 px-3 pt-16">
        {supportBanner && <div className="pb-2 pt-2">{supportBanner}</div>}
        {mfaBanner && <div className="pb-2 pt-2">{mfaBanner}</div>}
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className={`relative hidden shrink-0 transition-[width] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] md:block ${sidebarOpen ? "w-[212px]" : "w-16"}`}>
          <aside
            aria-label="Owner workspace navigation"
            onPointerEnter={(event) => {
              if (sidebarOpen || event.pointerType !== "mouse") return;
              restRef.current = window.setTimeout(() => setFloating(true), 160);
            }}
            onPointerLeave={() => { window.clearTimeout(restRef.current); setFloating(false); }}
            className={`absolute bottom-3 left-3 top-2 z-30 overflow-hidden rounded-lg border border-solid border-[#1d5b53] bg-[#063f3a] text-white transition-[width,box-shadow] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] ${sidebarOpen || floating ? "w-[200px]" : "w-[52px]"} ${floating && !sidebarOpen ? "shadow-[0_18px_40px_rgba(4,34,30,0.35)]" : ""}`}
          >
            <OwnerSidebar slim={!sidebarOpen && !floating} floating={floating && !sidebarOpen} unreadCount={unreadCount} stays={stays} />
          </aside>
        </div>

        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <button
              type="button"
              aria-label="Close sidebar"
              className="absolute inset-0 border-0 bg-black/35 backdrop-blur-sm nols-soft-overlay"
              onClick={() => setMobileSidebarOpen(false)}
            />
            <aside className="absolute bottom-[calc(3.625rem+env(safe-area-inset-bottom))] left-0 top-16 w-[min(16.5rem,calc(100vw-1rem))] p-3 nols-soft-popover">
              <div
                className="h-full min-h-0 overflow-hidden rounded-lg border border-solid border-[#1d5b53] bg-[#063f3a] text-white shadow-[0_14px_34px_rgba(8,47,42,0.18)]"
                onClickCapture={(event) => {
                  const target = event.target as HTMLElement | null;
                  if (target?.closest("a[href]")) setMobileSidebarOpen(false);
                }}
              >
                <OwnerSidebar unreadCount={unreadCount} stays={stays} />
              </div>
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-[calc(4.625rem+env(safe-area-inset-bottom))] pt-3 sm:px-3 md:pb-3 md:pt-2">
            <div className="w-full min-w-0 max-w-none">{children}</div>
          </main>

          <div className="hidden shrink-0 md:block">
            <OwnerFooter />
          </div>
        </div>
      </div>

      <MobileOwnerNav leaving={stays.leaving} />
    </div>
  );
}
