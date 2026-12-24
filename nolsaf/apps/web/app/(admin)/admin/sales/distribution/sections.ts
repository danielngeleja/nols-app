import { Ban, Coins, LayoutDashboard, Route, Users } from "lucide-react";

const ROOT = "/admin/sales/distribution";
/** Distribution, one job to a page. The side menu and the page heading both read this. `period` marks the pages that count days. */
export const DISTRIBUTION_SECTIONS = [
  { href: ROOT, label: "Overview", title: "Distribution", icon: LayoutDashboard, period: true },
  { href: `${ROOT}/partners`, label: "Partners", title: "Partners", icon: Users, period: true },
  { href: `${ROOT}/visitors`, label: "Visitors", title: "Visitors", icon: Route, period: true },
  { href: `${ROOT}/earnings`, label: "Earnings", title: "Earnings", icon: Coins, period: true },
  { href: `${ROOT}/blocked`, label: "Blocked", title: "Blocked", icon: Ban, period: false },
];
