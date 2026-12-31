/** The pages of the sales workspace, gathered by what the partner came to do. */
import {
  BarChart3, Bell, Building2, CalendarHeart, FileText, Handshake, HousePlus, LayoutDashboard, LifeBuoy, Trophy, Users, WalletCards,
} from "lucide-react";
import type { SideEntry, SideItem, SideSection } from "@/components/SideMenu";

export type SalesAccess = {
  isTeamLead: boolean;
  isRegionLead: boolean;
  /** Last month's winning team, when it is this partner's team. */
  topTeamMonth: string | null;
  desk: "ACTIVE" | "PENDING_ACCEPTANCE" | null;
  /** Homes this partner still has to answer for. */
  homes: number;
};
export const NO_ACCESS: SalesAccess = { isTeamLead: false, isRegionLead: false, topTeamMonth: null, desk: null, homes: 0 };

const page = (href: string, label: string, Icon: SideItem["Icon"]): SideItem => ({ href, label, Icon });
/** A row that opens its pages. With one page only, it is that page. */
const group = (label: string, pages: SideItem[]): SideEntry => (pages.length === 1 ? pages[0] : { href: pages[0].href, label, Icon: pages[0].Icon, also: pages.slice(1).map(({ href }) => href), pages });

export function salesMenu({ isTeamLead, isRegionLead, desk, homes }: SalesAccess, unread: number, hire: boolean): SideSection[] {
  return [
    {
      title: null,
      rows: [
        { ...page("/sales", "Overview", LayoutDashboard), exact: true },
        { ...page("/sales/home-requests", "Homes to find", HousePlus), waiting: homes },
        { ...page("/sales/notifications", "Notifications", Bell), waiting: unread },
      ],
    },
    {
      title: "Work",
      rows: [
        group("Owners", [page("/sales/leads", "Leads", Building2), page("/sales/properties", "Properties", Building2), page("/sales/inspections", "Inspections", Building2)]),
        page("/sales/distribution", "Distribution", BarChart3),
        group("Events", [page("/sales/events", "Manage Events", CalendarHeart), ...(hire && desk ? [page("/sales/event-requests", "Hired events", CalendarHeart)] : [])]),
        // A newly granted desk waits for the partner to accept its terms.
        ...(desk ? [{ ...page("/sales/agency", "Agency Desk", Handshake), say: desk === "PENDING_ACCEPTANCE" ? "Accept" : undefined }] : []),
      ],
    },
    {
      title: "You",
      rows: [
        group("Team", [page("/sales/leaderboard", "Leaderboard", isTeamLead || isRegionLead ? Users : Trophy), ...(isTeamLead ? [page("/sales/team", "My team", Users)] : []), ...(isRegionLead ? [page("/sales/region", "My region", Users)] : [])]),
        group("Money", [page("/sales/earnings", "Earnings", WalletCards), page("/sales/payouts", "Payouts", WalletCards), page("/sales/statements", "Statements", WalletCards)]),
        group("Documents", [page("/sales/contract", "Contract", FileText), page("/sales/id-card", "My ID card", FileText), page("/sales/materials", "Marketing materials", FileText)]),
        page("/sales/support", "Support", LifeBuoy),
      ],
    },
  ];
}
/** Every page, to say which one is being opened. */
export const pagesOf = (sections: SideSection[]): SideItem[] => sections.flatMap(({ rows }) => rows.flatMap((row) => row.pages ?? [row]));
