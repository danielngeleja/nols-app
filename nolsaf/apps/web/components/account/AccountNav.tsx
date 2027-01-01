"use client";

// One line that ties the guest's own pages together.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Car, Compass, Heart, ShieldCheck, User, Users } from "lucide-react";
import css from "./account.module.css";

const PAGES = [
  { href: "/account", label: "Profile", Icon: User, also: ["/account/karibu"] },
  { href: "/account/bookings", label: "Stays", Icon: CalendarDays, also: ["/account/cancellations", "/account/event-requests"] },
  { href: "/account/rides", label: "Rides", Icon: Car, also: [] },
  { href: "/account/group-stays", label: "Group stays", Icon: Users, also: [] },
  { href: "/account/tour-packages", label: "Tours", Icon: Compass, also: [] },
  { href: "/account/saved", label: "Saved", Icon: Heart, also: [] },
  { href: "/account/security", label: "Security", Icon: ShieldCheck, also: [] },
];

/** Pages that carry the tabs inside their own card. */
const OWN = ["/account", "/account/karibu", "/account/bookings", "/account/bookings/long-stays", "/account/event-requests", "/account/cancellations"];
function useCurrent() {
  const path = (usePathname() ?? "").replace(/\/+$/, "");
  const here = (base: string) => path === base || (base !== "/account" && path.startsWith(`${base}/`));
  return { path, current: PAGES.find((page) => here(page.href) || page.also.some(here)) };
}
export function AccountTabs({ className }: { className: string }) {
  const { current } = useCurrent();
  return <nav className={className} aria-label="Your account">{PAGES.map(({ href, label, Icon }) => <Link key={href} href={href} aria-current={current?.href === href ? "page" : undefined}><Icon aria-hidden />{label}</Link>)}</nav>;
}

export default function AccountNav() {
  const { path, current } = useCurrent();
  // A receipt is a page to print, so it stands alone.
  if (!current || OWN.includes(path) || `${path}/`.startsWith("/account/rides/") || `${path}/`.startsWith("/account/security/") || `${path}/`.startsWith("/account/cancellations/") || path.endsWith("/receipt")) return null;
  return <AccountTabs className={`${css.nav} print:hidden`} />;
}
