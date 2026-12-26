"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Archive, Clock3, History, Wallet, Waypoints } from "lucide-react";
import css from "@/components/owner-payouts/owner-payouts.module.css";

/**
 * Owner Payouts workspace: one card for the owner's money, in one vocabulary
 * (Being checked, Ready, On hold, On its way, Paid). Claims paid by invoice
 * live only under "Claims", so the two ways never share a list.
 */
const TABS = [
  { href: "/owner/payouts", label: "Overview", Icon: Waypoints, says: "From the guest's code to your account." },
  { href: "/owner/payouts/in-progress", label: "By stay", Icon: Clock3, says: "Every stay that still has money to bring you." },
  { href: "/owner/payouts/history", label: "History", Icon: History, says: "Everything that is finished, with its receipt." },
  { href: "/owner/payouts/account", label: "Payout account", Icon: Wallet, says: "Where your money is sent, and how it is protected." },
  { href: "/owner/payouts/older-claims", label: "Claims", Icon: Archive, says: "Stays that are paid by invoice." },
];

export default function OwnerPayoutsLayout({ children }: { children: ReactNode }) {
  const path = usePathname() || TABS[0].href;
  const current = TABS.slice(1).find((tab) => path.startsWith(tab.href)) ?? TABS[0];

  return (
    <div className="w-full pb-6">
      <div className={css.card}>
        <header className={css.top}>
          <h1>Payouts</h1>
          <p>{current.says}</p>
          <nav className={css.tabs} aria-label="Payouts sections">
            {TABS.map((tab) => (
              <Link key={tab.href} href={tab.href} aria-current={tab === current ? "page" : undefined}><tab.Icon aria-hidden /> {tab.label}</Link>
            ))}
          </nav>
        </header>
        {children}
      </div>
    </div>
  );
}
