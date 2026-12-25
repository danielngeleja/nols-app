"use client";

/**
 * Admin top bar: one row. Side menu, logo, where you are, the main sections as
 * icons with what waits in them, search, notifications and your own menu.
 *
 * Geometry contract with app/(admin)/admin/layout.tsx:
 *  - Width: no horizontal margin. The bar fills .public-container's content box,
 *    which is where the sidebar starts and where the workspace ends.
 *  - Height: 12 + 48 = 60px. The layout starts its sidebar and content at
 *    4.5rem (72px), so changing the height means changing those numbers too.
 *  - The bar must not clip: the search results and your menu hang below it.
 */

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  type LucideIcon,
  Building2,
  CalendarDays,
  CheckCircle2,
  CreditCard,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  Settings,
  User,
  X,
  Zap,
} from "lucide-react";
import { clearAuthToken } from "@/lib/apiClient";
import { fetchAccountSession } from "@/lib/accountSession";
import WorkspaceSwitcher from "@/components/WorkspaceSwitcher";
import BrandMark from "@/components/BrandMark";
import AdminAlerts from "@/components/AdminAlerts";
import AdminJumpSearch from "@/components/AdminJumpSearch";
import { ADMIN_NAV_PAGES } from "@/components/AdminSidebar";
import { useAdminNavCounts, type AdminNavCounts } from "@/lib/useAdminNavCounts";
import { useAdminRecordName } from "@/lib/adminRecordName";
import styles from "./admin-bar.module.css";

const PRIMARY_TABS: Array<{ href: string; label: string; icon: LucideIcon; exact?: boolean; count?: keyof AdminNavCounts }> = [
  { href: "/admin/home", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/action-center", label: "Actions", icon: Zap },
  { href: "/admin/properties/previews", label: "Approvals", icon: CheckCircle2, count: "listings" },
  { href: "/admin/payments", label: "Payments", icon: CreditCard, count: "payouts" },
  { href: "/admin/bookings", label: "Bookings", icon: CalendarDays },
  { href: "/admin/finance", label: "Revenue", icon: BarChart3 },
  { href: "/admin/nrms", label: "NRMS", icon: Building2 },
];

const PROFILE_LINKS = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/profile", label: "My profile", icon: User },
  { href: "/admin/management/settings", label: "Settings", icon: Settings },
  { href: "/admin/support", label: "Support", icon: LifeBuoy },
];

function isActive(pathname: string, tab: { href: string; exact?: boolean }) {
  return tab.exact ? pathname === tab.href : pathname.startsWith(tab.href);
}

/** Where you are, from the sidebar's page index: the longest page path that contains this one. */
function locate(pathname: string) {
  let best: (typeof ADMIN_NAV_PAGES)[number] | null = null;
  for (const p of ADMIN_NAV_PAGES) {
    if ((pathname === p.href || pathname.startsWith(p.href + "/")) && (!best || p.href.length > best.href.length)) best = p;
  }
  if (!best) return null;
  const deeper = pathname.length > best.href.length;
  // A customer record sits under the users dashboard but belongs to the list.
  if (deeper && best.href === "/admin/users") return { parent: { label: "Customers", href: "/admin/users/list" }, page: null };
  if (deeper) return { parent: { label: best.label === "Dashboard" ? best.section : best.label, href: best.href }, page: null };
  return { parent: best.section === "Pages" ? null : { label: best.section, href: null }, page: best.label };
}

export default function AdminSiteHeader({ unreadMessages = 0 }: { unreadMessages?: number }) {
  const pathname = usePathname() ?? "";
  const navCounts = useAdminNavCounts();
  const here = useMemo(() => locate(pathname), [pathname]);
  const recordName = useAdminRecordName();
  const [searchOpen, setSearchOpen] = useState(false);
  const findRef = useRef<HTMLDivElement>(null);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [sessionRemainingSec, setSessionRemainingSec] = useState<number | null>(null);
  const logoutInProgressRef = useRef(false);

  const logoutAndRedirect = useCallback(async () => {
    if (logoutInProgressRef.current) return;
    logoutInProgressRef.current = true;
    setProfileOpen(false);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } catch {
      // Redirect anyway; the server already considers the session expired.
    } finally {
      clearAuthToken();
      window.location.replace("/admin/login");
    }
  }, []);

  const toggleSidebar = () => {
    try {
      window.dispatchEvent(new CustomEvent("toggle-admin-sidebar", { detail: { source: "header" } }));
    } catch {
      // ignore
    }
  };

  const handleRefresh = () => {
    setIsRefreshing(true);
    try {
      window.location.reload();
    } finally {
      setIsRefreshing(false);
    }
  };

  // Live unread badge: the alerts panel and the socket listener both broadcast here.
  useEffect(() => {
    const onNotification = () => setUnreadCount((current) => (current ?? 0) + 1);
    const onUnreadChange = (event: Event) => {
      const detail = (event as CustomEvent<{ count?: number; delta?: number }>).detail;
      setUnreadCount((current) =>
        typeof detail?.count === "number" ? Math.max(0, detail.count) : Math.max(0, (current ?? 0) + (detail?.delta ?? 0))
      );
    };
    window.addEventListener("nols:admin-notification", onNotification);
    window.addEventListener("nols:admin-unread-change", onUnreadChange);
    return () => {
      window.removeEventListener("nols:admin-notification", onNotification);
      window.removeEventListener("nols:admin-unread-change", onUnreadChange);
    };
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") sessionStorage.setItem("navigationContext", "admin");

    (async () => {
      const ac = new AbortController();
      const t = window.setTimeout(() => ac.abort(), 8_000);
      try {
        const r = await fetch("/api/admin/notifications?tab=unread&page=1&pageSize=1", {
          credentials: "include",
          signal: ac.signal,
        });
        if (!r.ok) return;
        const data = await r.json();
        if (typeof data.totalUnread === "number") setUnreadCount(data.totalUnread);
      } catch {
        // non-critical: no badge shown
      } finally {
        window.clearTimeout(t);
      }
    })();

    (async () => {
      const ac = new AbortController();
      const t = window.setTimeout(() => ac.abort(), 8_000);
      try {
        const response = await fetchAccountSession({ signal: ac.signal });
        const data = response.data;
        if (data?.avatarUrl) setAvatarUrl(data.avatarUrl);
        const displayName = data?.displayName || data?.fullName || data?.name || data?.email;
        if (displayName) setUserName(displayName);
        if (data?.email) setUserEmail(data.email);
      } catch {
        // non-critical: avatar and name stay empty
      } finally {
        window.clearTimeout(t);
      }
    })();
  }, []);

  // A new photo or name from My profile shows here at once.
  useEffect(() => {
    const onChange = (event: Event) => {
      const next = (event as CustomEvent<{ avatarUrl?: string; name?: string }>).detail ?? {};
      if (next.avatarUrl) setAvatarUrl(next.avatarUrl);
      if (next.name) setUserName(next.name);
    };
    window.addEventListener("account:avatarUrl", onChange);
    return () => window.removeEventListener("account:avatarUrl", onChange);
  }, []);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    document.addEventListener("click", onClickOutside);
    return () => document.removeEventListener("click", onClickOutside);
  }, []);

  // Escape closes the menu; a new page closes the menu and the small-screen search.
  useEffect(() => {
    if (!profileOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setProfileOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [profileOpen]);
  useEffect(() => { setProfileOpen(false); setSearchOpen(false); }, [pathname]);
  useEffect(() => { if (searchOpen) findRef.current?.querySelector("input")?.focus(); }, [searchOpen]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const ac = new AbortController();
      const t = window.setTimeout(() => ac.abort(), 8_000);
      try {
        const resp = await fetch("/api/auth/session", { method: "GET", credentials: "include", signal: ac.signal });
        if (!resp.ok) {
          if (resp.status === 401 || resp.status === 403) void logoutAndRedirect();
          return;
        }
        const json = await resp.json();
        if (cancelled) return;
        setSessionExpiresAt(typeof json?.expiresAt === "string" ? json.expiresAt : null);
        setSessionRemainingSec(typeof json?.remainingSec === "number" ? json.remainingSec : null);
      } catch {
        // non-critical: countdown simply not shown
      } finally {
        window.clearTimeout(t);
      }
    }
    load();
    const id = window.setInterval(load, 5 * 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [logoutAndRedirect]);

  useEffect(() => {
    if (!sessionExpiresAt) return;
    const expiryMs = new Date(sessionExpiresAt).getTime();
    if (!Number.isFinite(expiryMs)) return;
    const tick = () => setSessionRemainingSec(Math.max(0, Math.floor((expiryMs - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [sessionExpiresAt]);

  useEffect(() => {
    if (typeof sessionRemainingSec !== "number") return;
    if (sessionRemainingSec <= 0) void logoutAndRedirect();
  }, [logoutAndRedirect, sessionRemainingSec]);

  const sessionLabel = useMemo(() => {
    if (typeof sessionRemainingSec !== "number") return null;
    const minutes = Math.floor(sessionRemainingSec / 60);
    const seconds = sessionRemainingSec % 60;
    return `${minutes}:${String(seconds).padStart(2, "0")}`;
  }, [sessionRemainingSec]);

  const sessionCritical = typeof sessionRemainingSec === "number" && sessionRemainingSec <= 5 * 60;
  const sessionLow = typeof sessionRemainingSec === "number" && sessionRemainingSec <= 15 * 60;
  // The longest time seen stands for the full length, and never less than an hour, so a page opened
  // near the end does not show a full ring.
  const [sessionTotal, setSessionTotal] = useState(3600);
  useEffect(() => {
    if (typeof sessionRemainingSec === "number" && sessionRemainingSec > sessionTotal) setSessionTotal(sessionRemainingSec);
  }, [sessionRemainingSec, sessionTotal]);
  const sessionPct = sessionTotal > 0 && typeof sessionRemainingSec === "number" ? Math.max(0, Math.min(1, sessionRemainingSec / sessionTotal)) : 1;

  const badgeCount = unreadCount ?? unreadMessages;
  const bypassAvatarOptimizer = Boolean(avatarUrl && /^https?:\/\//i.test(avatarUrl));
  const initials = (userName || "Admin").split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const minutesLeft = typeof sessionRemainingSec === "number" ? Math.max(1, Math.ceil(sessionRemainingSec / 60)) : null;
  const sections = PRIMARY_TABS.map((tab) => ({ ...tab, waiting: (tab.count && navCounts?.[tab.count]) || 0 }));

  return (
    <header id="admin-site-header" className={styles.shell}>
      <div className="public-container">
        <div className={styles.bar}>
          <button type="button" onClick={toggleSidebar} className={styles.icon} aria-label="Side menu" title="Side menu"><Menu aria-hidden /></button>
          <Link href="/admin/home" className={styles.icon} aria-label="NoLSAF admin home" title="Admin home"><BrandMark size={22} className={styles.logo} /></Link>

          {here && (
            <nav className={styles.path} aria-label="Where you are">
              {here.parent && (here.parent.href ? <Link href={here.parent.href}>{here.parent.label}</Link> : <span>{here.parent.label}</span>)}
              {here.parent && <i aria-hidden>/</i>}
              <b title={here.page ?? recordName ?? undefined}>{here.page ?? recordName ?? "Record"}</b>
            </nav>
          )}

          <nav className={styles.tabs} aria-label="Main admin sections">
            {sections.map((tab) => (
              <Link key={tab.href} href={tab.href} aria-label={tab.waiting ? `${tab.label}, ${tab.waiting} waiting` : tab.label} title={tab.waiting ? `${tab.waiting} waiting` : undefined} aria-current={isActive(pathname, tab) ? "page" : undefined}>
                <tab.icon aria-hidden />
                <span>{tab.label}</span>
                {tab.waiting > 0 && <b>{tab.waiting > 99 ? "99+" : tab.waiting}</b>}
              </Link>
            ))}
          </nav>

          <button type="button" onClick={() => setSearchOpen(true)} className={`${styles.icon} ${styles.seek}`} aria-label="Search" title="Search" aria-expanded={searchOpen}><Search aria-hidden /></button>
          <div ref={findRef} className={styles.find} data-open={searchOpen || undefined}>
            <AdminJumpSearch sections={sections} onClose={() => setSearchOpen(false)} />
            <button type="button" onClick={() => setSearchOpen(false)} className={`${styles.icon} ${styles.shut}`} aria-label="Close search"><X aria-hidden /></button>
          </div>

          <AdminAlerts unread={badgeCount} />

          <div ref={profileRef} className={styles.me}>
            <button type="button" onClick={() => setProfileOpen((v) => !v)} className={styles.who} data-ending={sessionCritical || undefined} aria-label={minutesLeft ? `Your menu, ${minutesLeft} minutes left` : "Your menu"} aria-expanded={profileOpen} title={minutesLeft ? `${minutesLeft} min left` : undefined}>
              {sessionLow && sessionLabel && <span className={styles.time}>{sessionLabel} left</span>}
              <span className={styles.ring}>
                <svg viewBox="0 0 36 36" aria-hidden>
                  <circle cx="18" cy="18" r="16.5" />
                  <circle className={styles.left} cx="18" cy="18" r="16.5" pathLength={100} strokeDasharray={100} strokeDashoffset={100 * (1 - sessionPct)} />
                </svg>
                <span className={styles.face}>{avatarUrl ? <Image src={avatarUrl} alt="" fill sizes="27px" unoptimized={bypassAvatarOptimizer} /> : initials}</span>
              </span>
            </button>

            {profileOpen && (
              <div className={styles.menu}>
                <div className={styles.id}>
                  <b>{userName || "Administrator"}</b>
                  {userEmail && <span title={userEmail}>{userEmail}</span>}
                  {minutesLeft && <span title={sessionExpiresAt ? `Ends at ${new Date(sessionExpiresAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })} EAT` : undefined}>Signed in, {minutesLeft} min left</span>}
                </div>
                {PROFILE_LINKS.map((item) => (
                  <Link key={item.href} href={item.href} onClick={() => setProfileOpen(false)} className={styles.item}><item.icon aria-hidden />{item.label}</Link>
                ))}
                <button type="button" onClick={handleRefresh} disabled={isRefreshing} className={styles.item}><RefreshCw aria-hidden />Refresh</button>
                <WorkspaceSwitcher currentWorkspace="NORMAL" variant="menu-dark" />
                <button type="button" onClick={logoutAndRedirect} className={`${styles.item} ${styles.out}`}><LogOut aria-hidden />Sign out</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
