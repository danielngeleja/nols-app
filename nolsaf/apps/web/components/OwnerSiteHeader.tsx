"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import {
  Bell,
  Building2,
  Calendar,
  ChevronDown,
  DoorOpen,
  FileText,
  LifeBuoy,
  LogOut,
  Menu as MenuIcon,
  Plus,
  Settings as SettingsIcon,
  User,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import ClientErrorBoundary from "@/components/ClientErrorBoundary";
import WorkspaceSwitcher from "@/components/WorkspaceSwitcher";
import { clearAuthToken } from "@/lib/apiClient";
import { fetchAccountSession } from "@/lib/accountSession";
import OwnerPhoto from "./owner/OwnerPhoto";
import menu from "./owner-profile-menu.module.css";
import top from "./owner-top-bar.module.css";

const LegalModal = dynamic(() => import("@/components/LegalModal"), { ssr: false });

/** What an owner starts most often, one tap from anywhere. */
const QUICK_CREATE: Array<{ href: string; label: string; Icon: LucideIcon }> = [
  { href: "/owner/bookings/validate", label: "Check in a guest", Icon: DoorOpen },
  { href: "/owner/bookings/checked-in", label: "Create an invoice", Icon: FileText },
  { href: "/owner/properties/add", label: "Add a property", Icon: Building2 },
];

/** `root` is the part of the address that marks a row as the current one, when it is wider than the link. */
const PROFILE_LINKS: Array<Array<{ href: string; label: string; Icon: LucideIcon; root?: string }>> = [
  [
    { href: "/owner/profile", label: "My profile", Icon: User },
    { href: "/owner/properties/approved", label: "My properties", Icon: Building2, root: "/owner/properties" },
    { href: "/owner/bookings", label: "All bookings", Icon: Calendar },
    { href: "/owner/payouts", label: "My payouts", Icon: Wallet },
  ],
  [
    { href: "/owner/support", label: "Help and support", Icon: LifeBuoy },
    { href: "/owner/settings", label: "Settings", Icon: SettingsIcon },
  ],
];

export default function OwnerSiteHeader({ unreadMessages = 0 }: { unreadMessages?: number }) {
  const pathname = usePathname() ?? "";
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveFailed, setLeaveFailed] = useState(false);
  const profileDropdownRef = useRef<HTMLDivElement>(null);
  const createRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem("navigationContext", "owner");
    }

    let active = true;
    let refreshingProfile = false;
    const refreshProfile = async () => {
      if (refreshingProfile || document.visibilityState !== "visible") return;
      refreshingProfile = true;
      try {
        const r = await fetchAccountSession({ cache: "no-store" });
        if (!active || !r.ok) return;
        const me = r.data;
        setAvatarUrl(me?.avatarUrl || null);
        setUserName(me?.displayName || me?.fullName || me?.name || null);
        setUserEmail(me?.email || null);
      } catch {
        // Keep the current identity if the session refresh cannot complete.
      } finally {
        refreshingProfile = false;
      }
    };
    void refreshProfile();

    if (typeof window === "undefined") return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(target)) setProfileDropdownOpen(false);
      if (createRef.current && !createRef.current.contains(target)) setCreateOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setProfileDropdownOpen(false);
      setCreateOpen(false);
    };

    const handleProfileUpdated = (e: Event) => {
      try {
        const ce = e as CustomEvent<any>;
        const nextAvatarUrl = ce?.detail?.avatarUrl;
        if (typeof nextAvatarUrl === "string" && nextAvatarUrl.trim()) {
          setAvatarUrl(nextAvatarUrl.trim());
        }
      } catch {
        // ignore
      }
    };

    document.addEventListener("click", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    document.addEventListener("visibilitychange", refreshProfile);
    window.addEventListener("focus", refreshProfile);
    window.addEventListener("nolsaf:profile-updated", handleProfileUpdated as EventListener);
    return () => {
      active = false;
      document.removeEventListener("click", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("visibilitychange", refreshProfile);
      window.removeEventListener("focus", refreshProfile);
      window.removeEventListener("nolsaf:profile-updated", handleProfileUpdated as EventListener);
    };
  }, []);

  // Menus close when the owner moves to another page.
  useEffect(() => {
    setProfileDropdownOpen(false);
    setCreateOpen(false);
  }, [pathname]);

  const toggleSidebar = () => {
    try {
      const source = window.innerWidth < 768 ? "mobile-burger" : "header";
      window.dispatchEvent(new CustomEvent("toggle-owner-sidebar", { detail: { source } }));
    } catch {
      // ignore
    }
  };
  const name = (userName || "").trim() || "Owner";
  const logOut = async () => {
    setLeaving(true);
    setLeaveFailed(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
      if (response.status >= 500) throw new Error("logout failed");
      clearAuthToken();
      window.location.href = "/owner/login";
    } catch {
      setLeaving(false);
      setLeaveFailed(true);
    }
  };

  return (
    <header className="fixed left-0 right-0 top-0 z-50 bg-transparent text-white">
      <div className="relative box-border flex h-16 min-w-0 max-w-full items-center px-3">
        <div className={top.bar}>
          <button type="button" className={top.icon} onClick={toggleSidebar} aria-label="Toggle sidebar" title="Toggle sidebar"><MenuIcon aria-hidden /></button>
          <Link href="/owner" className={top.brand} aria-label="Owner dashboard">
            <Image src="/assets/NoLS2025-04.png" alt="" width={36} height={36} sizes="36px" loading="eager" priority />
            <span>NoLSAF</span>
          </Link>

          <div ref={createRef} className={top.hold}>
            <button type="button" className={top.new} aria-haspopup="menu" aria-expanded={createOpen} onClick={(e) => { e.stopPropagation(); setCreateOpen((open) => !open); setProfileDropdownOpen(false); }}>
              <Plus strokeWidth={2.5} aria-hidden /><span>New</span>
            </button>
            {createOpen && (
              <div className={menu.menu} role="menu">
                <div className={menu.group}>
                  {QUICK_CREATE.map(({ href, label, Icon }) => <Link key={href} href={href} role="menuitem" onClick={() => setCreateOpen(false)}><Icon aria-hidden />{label}</Link>)}
                </div>
              </div>
            )}
          </div>

          <Link href="/owner/notifications" className={top.icon} aria-label={unreadMessages > 0 ? `Notifications, ${unreadMessages} unread` : "Notifications"} title="Notifications">
            <Bell aria-hidden />{unreadMessages > 0 && <b>{unreadMessages > 99 ? "99+" : unreadMessages}</b>}
          </Link>

          <div ref={profileDropdownRef} className={top.hold}>
            <button type="button" className={top.me} aria-label="Profile menu" aria-expanded={profileDropdownOpen} onClick={(e) => { e.stopPropagation(); setProfileDropdownOpen((v) => !v); setLeaveFailed(false); setCreateOpen(false); }}>
              <OwnerPhoto url={avatarUrl} name={name} />
              <span><b>{name}</b><small>Property owner</small></span>
              <ChevronDown aria-hidden />
            </button>
            {profileDropdownOpen && (
                <div className={menu.menu}>
                  <div className={menu.who}>
                    <OwnerPhoto url={avatarUrl} name={name} large />
                    <div><b>{name}</b><small title={userEmail || undefined}>{userEmail || "No email on file"}</small></div>
                  </div>
                  {PROFILE_LINKS.map((links, i) => (
                    <div key={i} className={menu.group}>
                      {links.map(({ href, label, Icon, root = href }) => (
                        <Link key={href} href={href} aria-current={pathname === root || pathname.startsWith(`${root}/`) ? "page" : undefined}><Icon aria-hidden />{label}</Link>
                      ))}
                      {i > 0 && <WorkspaceSwitcher currentWorkspace="NORMAL" />}
                    </div>
                  ))}
                  <div className={menu.group}>
                    <button type="button" className={menu.out} disabled={leaving} onClick={() => void logOut()}><LogOut aria-hidden />{leaving ? "Logging out" : "Log out"}</button>
                    {leaveFailed && <p role="alert" className={menu.failed}>You are still logged in. Check your connection and try again.</p>}
                  </div>
                </div>
            )}
          </div>
        </div>
      </div>

      <ClientErrorBoundary>
        <LegalModal />
      </ClientErrorBoundary>
    </header>
  );
}
