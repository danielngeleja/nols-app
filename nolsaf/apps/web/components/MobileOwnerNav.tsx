"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BedDouble, Calendar, Home, QrCode, Wallet } from "lucide-react";
import styles from "./owner-dock.module.css";

const under = (path: string, href: string) => path === href || path.startsWith(href + "/");

/**
 * The owner's phone dock, in the green of the top bar and side menu. Checking
 * a guest in is the one filled button; `leaving` is the number of guests due
 * to check out, the same number the side menu shows.
 */
export default function MobileOwnerNav({ leaving = 0 }: { leaving?: number }) {
  const path = usePathname() || "";
  const checkIn = under(path, "/owner/bookings/validate");

  const places = [
    { href: "/owner", label: "Home", Icon: Home, on: path === "/owner" },
    { href: "/owner/bookings", label: "Bookings", Icon: Calendar, on: under(path, "/owner/bookings") && !checkIn, count: leaving },
    { href: "/owner/bookings/validate", label: "Check in", Icon: QrCode, on: checkIn, main: true },
    { href: "/owner/properties/availability", label: "Rooms", Icon: BedDouble, on: /^\/owner\/properties\/([^/]+\/)?(availability|layout)(\/|$)/.test(path) },
    { href: "/owner/payouts", label: "Payouts", Icon: Wallet, on: under(path, "/owner/payouts") || under(path, "/owner/revenue") },
  ];

  return (
    <nav className={styles.dock} aria-label="Owner shortcuts">
      <div>
        {places.map(({ href, label, Icon, on, count, main }) => (
          <Link key={href} href={href} aria-current={on ? "page" : undefined} data-main={main || undefined} aria-label={count ? `${label}, ${count} leaving` : undefined}>
            <Icon aria-hidden />
            <span>{label}</span>
            {count ? <b aria-hidden>{count > 99 ? "99+" : count}</b> : null}
          </Link>
        ))}
      </div>
    </nav>
  );
}
