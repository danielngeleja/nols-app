"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * The Drivers menu has one row per workspace. Pages that share a row (Payouts,
 * Rewards, Overview) show these tabs so each part stays one click away and the
 * old addresses keep working.
 */
const GROUPS = {
  overview: {
    label: "Overview",
    tabs: [
      { href: "/admin/drivers", label: "Overview" },
      { href: "/admin/drivers/stats", label: "Daily stats" },
      { href: "/admin/drivers/activities", label: "Activity log" },
    ],
  },
  payouts: {
    label: "Payouts",
    tabs: [
      { href: "/admin/drivers/invoices", label: "To approve" },
      { href: "/admin/drivers/paid", label: "Paid" },
      { href: "/admin/drivers/revenues", label: "NoLSAF earnings" },
    ],
  },
  rewards: {
    label: "Rewards",
    tabs: [
      { href: "/admin/drivers/levels", label: "Levels" },
      { href: "/admin/drivers/bonuses", label: "Bonuses" },
      { href: "/admin/drivers/referrals", label: "Referrals" },
    ],
  },
} as const;

export type DriverWorkspace = keyof typeof GROUPS;

export default function DriverWorkspaceTabs({ group }: { group: DriverWorkspace }) {
  const path = usePathname() ?? "";
  const g = GROUPS[group];
  const current = g.tabs.find((t) => path === t.href || path === `${t.href}/` || (t.href !== "/admin/drivers" && path.startsWith(`${t.href}/`)))?.href;
  return (
    <nav aria-label={g.label} className="flex items-center gap-5 overflow-x-auto border-0 border-b border-solid border-neutral-200 [box-sizing:border-box]">
      <span className="hidden flex-shrink-0 text-[12px] font-semibold text-neutral-400 sm:inline">{g.label}</span>
      {g.tabs.map((t) => {
        const on = t.href === current;
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined}
            className={`-mb-px inline-flex flex-shrink-0 items-center border-0 border-b-2 border-solid py-2.5 text-[13px] font-medium no-underline transition-colors ${on ? "border-[#02665e] text-neutral-900" : "border-transparent text-neutral-500 hover:text-neutral-800"}`}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
