"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BarChart3, BedDouble, CalendarDays, ChevronsLeft, ChevronsRight, CircleDollarSign, Coffee, FileText, Handshake, LayoutDashboard,
  LayoutGrid, Link2, LogOut, MessageSquareText, Package, ReceiptText, ShoppingBasket, SlidersHorizontal, Sparkles, Store, TrendingUp,
  Users, UsersRound, UserRoundCog, Wallet, WalletCards,
} from "lucide-react";
import BrandMark from "@/components/BrandMark";
import SideMenu, { type SideEntry, type SideItem, type SideSection } from "@/components/SideMenu";
import { homeNavPresentation, ordersNavPresentation, roleCanSee, type NrmsAttentionSnapshot } from "./nrmsNav";
import css from "./nrms-sidebar.module.css";

/** A page inside a group. `roles` narrows it further than the group's own rule; `rule` is the page that rule is read from. */
type Page = Omit<SideItem, "Icon"> & { waiting?: number; roles?: string[]; rule?: string };
/** A group whose pages each have their own rule has no rule itself. */
type Row = Omit<SideEntry, "pages"> & { pages?: Page[]; mixed?: boolean };

const N = "/owner/nrms";
const MANAGERS = ["OWNER", "MANAGER"];
const DESK = [...MANAGERS, "FRONT_DESK"];
const FLOOR = [...MANAGERS, "OUTLET_SUPERVISOR", "RESTAURANT", "BAR"];
/** The page a workspace opens on when the address does not say. */
const DEFAULTS: Record<string, string> = { provider: "EXPEDIA", section: "rates", view: "audit", outlet: "setup" };

/** The NRMS side menu, drawn by the same SideMenu as the owner and admin ones. */
export default function NrmsSidebar({ role, capabilities, subtitle, attention, outlets, slim, onToggle, onExit }: {
  role: string;
  capabilities: readonly string[] | undefined;
  subtitle: string;
  attention: NrmsAttentionSnapshot | null;
  outlets: Array<{ id: number; name: string; type: string }>;
  slim: boolean;
  /** Only the menu beside the page can be made slim; the phone drawer cannot. */
  onToggle?: () => void;
  onExit: () => void;
}) {
  const search = useSearchParams();
  const [floating, setFloating] = useState(false);
  const rest = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(rest.current), []);

  /** A page told apart by its address query, such as ?view=ledger. */
  const query = (base: string, key: string, value: string, label: string, more: Partial<Page> & { extra?: string } = {}): Page => {
    const { extra = "", ...page } = more;
    return { href: `${base}?${key}=${value}${extra}`, label, match: (p) => p === base && (search.get(key) ?? DEFAULTS[key]) === value, ...page };
  };
  const a = attention;
  const day = (date: string | null | undefined) => (date ? `&businessDate=${encodeURIComponent(date)}` : "");
  const orders = ordersNavPresentation(role), home = homeNavPresentation(role);
  // Outlets by name, under the orders they receive and under their menus.
  const orderOutlets = outlets.map((o) => query(`${N}/orders`, "outlet", String(o.id), o.name, { waiting: a?.orders.byOutlet?.find((x) => x.outletId === o.id)?.placedRoom }));
  const menuOutlets = outlets.map((o) => query(`${N}/outlets`, "outlet", String(o.id), o.name));
  const channel = (provider: string, label: string) => query(`${N}/channels`, "provider", provider, label, { waiting: a?.channels.byProvider?.find((x) => x.provider === provider)?.total });
  const control = (section: string, label: string) => query(`${N}/controls`, "section", section, label);
  const finance = (view: string, label: string, more: Parameters<typeof query>[4] = { roles: MANAGERS }) => query(`${N}/finance`, "view", view, label, more);

  const all: Array<{ title: string; rows: Row[] }> = [
    {
      title: "Stays",
      rows: [
        { href: N, label: home?.label ?? "Front desk", Icon: home?.icon ?? LayoutDashboard, exact: true, waiting: a?.frontDesk.total },
        { href: `${N}/inquiries`, label: "Reception inquiries", Icon: MessageSquareText, waiting: a?.inquiries.total },
        { href: `${N}/calendar`, label: "Room calendar", Icon: CalendarDays },
        // Reservations worked as one travelling party, not the owner's marketplace "Group stays".
        { href: `${N}/groups`, label: "Group reservations", Icon: UsersRound, waiting: a?.groups.total },
        { href: `${N}/guests`, label: "Guests", Icon: Users },
        { href: `${N}/housekeeping`, label: "Housekeeping", Icon: Sparkles, waiting: a?.housekeeping.total },
      ],
    },
    {
      title: "Food and drink",
      rows: [
        {
          href: `${N}/orders`, label: role === "RESTAURANT" ? "Food orders" : orders?.label ?? "Restaurant & bar", Icon: orders?.icon ?? ShoppingBasket, waiting: a?.orders.placedRoom,
          pages: [{ href: `${N}/orders`, label: "Live room orders", waiting: a?.orders.placedRoom }, query(`${N}/orders`, "view", "history", "Room order history", { match: (p) => p === `${N}/orders` && search.get("view") === "history" }), ...orderOutlets],
        },
        // Open tables are work under way, so the number stays until they are closed.
        { href: `${N}/tables`, label: "Tables & tabs", Icon: LayoutGrid, waiting: a?.orders.openTable, calm: true },
        { href: `${N}/breakfast`, label: "Breakfast list", Icon: Coffee },
        {
          href: `${N}/outlets`, label: "Outlets & menus", Icon: Store, mixed: true,
          pages: [query(`${N}/outlets`, "outlet", "setup", "Outlet setup", { rule: `${N}/outlets` }), ...menuOutlets.map((o) => ({ ...o, rule: `${N}/outlets` })), { href: `${N}/qr-codes`, label: "QR order points", rule: `${N}/qr-codes` }],
        },
        {
          href: `${N}/stock`, label: "Stock", Icon: Package, waiting: a?.stock.total,
          pages: [
            { href: `${N}/stock`, label: "Goods on hand" },
            // Menu items switched off or running low. The storekeeper handles goods only.
            query(`${N}/stock`, "view", "menu", "Menu availability", { roles: FLOOR, waiting: a?.stock.total, extra: a?.stock.total ? "&attention=1" : "", match: (p) => p === `${N}/stock` && search.get("view") === "menu" }),
            { href: `${N}/stock/operations`, label: "Store operations" },
            { href: `${N}/stock/purchasing`, label: "Purchasing" },
            { href: `${N}/stock/counts`, label: "Counts & variance" },
            { href: `${N}/stock/payables`, label: "Supplier payables", roles: MANAGERS },
            { href: `${N}/stock/insights`, label: "Stock insights", roles: MANAGERS },
            { href: `${N}/stock/items`, label: "Items & recipes", roles: MANAGERS },
          ],
        },
      ],
    },
    {
      title: "Selling",
      rows: [
        {
          href: `${N}/sales-channels`, label: "Sales", Icon: TrendingUp, mixed: true, waiting: a?.rateProposals.pending,
          pages: [
            { href: `${N}/sales-channels`, label: "Sales channels", rule: `${N}/sales-channels` },
            { href: `${N}/sales-performance`, label: "Sales production", rule: `${N}/sales-performance` },
            { href: `${N}/sales-rates`, label: "Rate proposals", rule: `${N}/sales-rates`, waiting: a?.rateProposals.pending },
          ],
        },
        { href: `${N}/channels`, label: "OTA channels", Icon: Link2, waiting: a?.channels.total, pages: [channel("EXPEDIA", "Expedia Group"), channel("BOOKING_COM", "Booking.com"), channel("AIRBNB", "Airbnb")] },
        {
          href: `${N}/agents`, label: "Travel agents", Icon: Handshake, waiting: a?.agents.total,
          pages: [
            { href: `${N}/agents`, label: "All travel agents", waiting: a?.agents.acceptedInvites },
            { href: `${N}/agents/partnerships`, label: "Partnership requests", waiting: a?.agents.partnershipRequests },
            { href: `${N}/agents/requests`, label: "Booking requests", waiting: a ? a.agents.bookingRequests + a.agents.guestManifests + a.agents.paymentDeclarations : 0 },
          ],
        },
      ],
    },
    {
      title: "Hotel",
      rows: [
        { href: `${N}/rooms`, label: "Rooms", Icon: BedDouble },
        { href: `${N}/controls`, label: "Hotel controls", Icon: SlidersHorizontal, pages: [control("rates", "Rates"), control("readiness", "Readiness"), control("service", "Service desk"), control("guest", "Guest journey"), control("portfolio", "Portfolio"), control("growth", "Growth")] },
        { href: `${N}/staff`, label: "Staff & roles", Icon: UserRoundCog },
      ],
    },
    {
      title: "Money",
      rows: [
        { href: `${N}/shift`, label: "Shift & cash", Icon: Wallet },
        { href: `${N}/payments`, label: "NoLSAF Payments", Icon: CircleDollarSign, waiting: a?.payments.actionRequired },
        {
          href: `${N}/finance`, label: "Finance & audit", Icon: WalletCards, waiting: a?.finance.total,
          pages: [
            finance("audit", "Night Audit", { roles: DESK, extra: day(a?.finance.targetBusinessDate), waiting: a ? a.finance.unclassifiedTenders + a.finance.overdueBusinessDays : 0 }),
            finance("cashiers", "Cashier variance", { roles: DESK, extra: day(a?.finance.unreconciledBusinessDate), waiting: a?.finance.unreconciledShifts }),
            finance("expenses", "Expenses"),
            finance("ledger", "Accounting ledger"),
            finance("tax", "Tax register"),
            finance("nbs", "NBS statistics"),
          ],
        },
        { href: `${N}/analytics`, label: "Reports", Icon: BarChart3, mixed: true, pages: [{ href: `${N}/analytics`, label: "Revenue & analytics", rule: `${N}/analytics` }, { href: `${N}/reports`, label: "All reports", rule: `${N}/reports` }] },
        { href: `${N}/billing`, label: "NRMS billing", Icon: ReceiptText },
      ],
    },
  ];

  const sees = (href: string) => roleCanSee(href, role, capabilities);
  const waitingAt: Record<string, number> = {};
  const sections: SideSection[] = all.map(({ title, rows }) => ({
    title,
    rows: rows.flatMap((row): SideEntry[] => {
      const { mixed, pages, ...entry } = row;
      if (!mixed && !sees(row.href)) return [];
      if (!pages) return [entry];
      const shown = pages.filter((page) => (!page.rule || sees(page.rule)) && (!page.roles || page.roles.includes(role)));
      if (!shown.length) return [];
      // One page left for this role: the row is that page, under its own name.
      if (mixed && shown.length === 1) return [{ ...entry, href: shown[0].href, label: shown[0].label, Icon: shown[0].href === `${N}/reports` ? FileText : row.Icon, waiting: shown[0].waiting, active: shown[0].match }];
      shown.forEach((page) => { if (page.waiting) waitingAt[page.href] = page.waiting; });
      // Waiting work is never lost when the group opens, even if its page is not for this role.
      if (entry.waiting && !shown.some((page) => page.waiting)) waitingAt[shown[0].href] = entry.waiting;
      const inside = (p: string, href: string) => p === href || p.startsWith(`${href}/`);
      return [{
        ...entry,
        href: mixed ? shown[0].href : entry.href,
        active: (p) => (!mixed && inside(p, row.href)) || shown.some((page) => inside(p, page.href) || Boolean(page.match?.(p))),
        pages: shown.map(({ href, label, match }) => ({ href, label, match, Icon: row.Icon })),
      }];
    }),
  })).filter((section) => section.rows.length > 0);

  const narrow = slim && !floating;
  const menu = (
    <aside
      className={css.side}
      data-slim={narrow || undefined}
      data-floating={(slim && floating) || undefined}
      aria-label="NRMS workspace navigation"
      onPointerEnter={(event) => {
        if (!slim || event.pointerType !== "mouse") return;
        rest.current = window.setTimeout(() => setFloating(true), 160);
      }}
      onPointerLeave={() => { window.clearTimeout(rest.current); setFloating(false); }}
    >
      <div className={css.head}>
        <span className={css.mark}><BrandMark size={18} /></span>
        <div><h1>NRMS</h1><p title={subtitle}>{subtitle}</p></div>
      </div>
      <div className={css.menu}><SideMenu sections={sections} waitingAt={waitingAt} root={N} label="NRMS pages" slim={narrow} floating={slim && floating} /></div>
      <div className={css.foot}>
        <button type="button" onClick={onExit} title={narrow ? "Exit NRMS" : undefined}><LogOut aria-hidden /><span>Exit NRMS</span></button>
        {onToggle && <button type="button" className={css.fold} onClick={() => { setFloating(false); onToggle(); }} aria-label={slim ? "Keep the menu open" : "Show icons only"} title={slim ? "Keep the menu open" : "Show icons only"}>{slim ? <ChevronsRight aria-hidden /> : <ChevronsLeft aria-hidden />}</button>}
      </div>
    </aside>
  );
  return onToggle ? <div className={css.place} data-slim={slim || undefined}>{menu}</div> : menu;
}
