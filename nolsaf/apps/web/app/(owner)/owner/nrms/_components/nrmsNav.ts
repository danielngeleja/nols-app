import { Store, TrendingUp, UtensilsCrossed, Wine, type LucideIcon } from "lucide-react";

/** What waits in each part of NRMS, for the caller's role. */
export type NrmsAttentionSnapshot = {
  generatedAt: string;
  refreshAfterSeconds: number;
  frontDesk: { arrivals: number; departures: number; total: number };
  inquiries: { new: number; open: number; overdue: number; total: number };
  groups: { dueStays: number; blockReviews: number; total: number };
  housekeeping: { tasks: number; untrackedRooms: number; total: number };
  orders: { openRoom: number; openTable: number; placedRoom: number; placedTable: number; total: number; byOutlet: Array<{ outletId: number; openRoom: number; placedRoom: number }> };
  stock: { low: number; out: number; total: number };
  agents: { partnershipRequests: number; acceptedInvites: number; bookingRequests: number; guestManifests: number; paymentDeclarations: number; total: number };
  rateProposals: { pending: number; total: number };
  channels: { connections: number; alerts: number; issues: number; total: number; byProvider: Array<{ provider: string; total: number }> };
  finance: {
    unclassifiedTenders: number;
    overdueBusinessDays: number;
    unreconciledShifts: number;
    total: number;
    unclassifiedBusinessDate: string | null;
    overdueBusinessDate: string | null;
    unreconciledBusinessDate: string | null;
    targetBusinessDate: string | null;
  };
  payments: { actionRequired: number; total: number };
};

// Outlet staff serve one side only, so the shared "Restaurant & bar" entry is
// renamed and re-iconed to match the assigned role.
export function ordersNavPresentation(role: string): { label: string; icon: LucideIcon } | null {
  if (role === "BAR") return { label: "Bar orders", icon: Wine };
  if (role === "RESTAURANT") return { label: "Restaurant orders", icon: UtensilsCrossed };
  if (role === "OUTLET_SUPERVISOR") return { label: "Outlet orders", icon: Store };
  return null;
}

/**
 * The NRMS home is composed per role (see the home page itself), so the link
 * to it has to be named for what the role will actually find there. Calling a
 * sales executive's pipeline "Front desk" was the visible half of the same
 * mistake as sending them to arrivals and departures.
 */
export function homeNavPresentation(role: string): { label: string; icon: LucideIcon } | null {
  if (role === "SALES_EXECUTIVE") return { label: "Sales desk", icon: TrendingUp };
  return null;
}

const NAV_CAPABILITY: Record<string, string> = {
  "/owner/nrms": "property.overview.read",
  "/owner/nrms/reservations": "reservation.read",
  "/owner/nrms/inquiries": "sales.inquiry.read",
  "/owner/nrms/calendar": "availability.read",
  "/owner/nrms/groups": "reservation.read",
  "/owner/nrms/guests": "guest.read",
  "/owner/nrms/housekeeping": "room_status.read",
  "/owner/nrms/orders": "outlet.read",
  "/owner/nrms/tables": "outlet.read",
  "/owner/nrms/breakfast": "outlet.read",
  "/owner/nrms/performance": "finance.revenue.read",
  "/owner/nrms/outlets": "outlet.read",
  "/owner/nrms/stock": "stock.read",
  "/owner/nrms/stock/items": "stock.catalog.manage",
  "/owner/nrms/qr-codes": "property.settings.read",
  "/owner/nrms/staff": "staff.directory.read",
  "/owner/nrms/shift": "finance.shift.read_own",
  "/owner/nrms/payments": "merchant.provider.activate",
  "/owner/nrms/finance": "finance.night_audit.read",
  "/owner/nrms/analytics": "finance.revenue.read",
  "/owner/nrms/reports": "finance.revenue.read",
  "/owner/nrms/billing": "nrms.subscription.manage",
  "/owner/nrms/rooms": "room_status.read",
  "/owner/nrms/controls": "property.settings.read",
  "/owner/nrms/sales-performance": "sales.analytics.read",
  "/owner/nrms/sales-rates": "rates.read",
  "/owner/nrms/controls?section=guest": "sales.inquiry.read",
  "/owner/nrms/sales-channels": "distribution.read",
  "/owner/nrms/channels": "distribution.manage",
  "/owner/nrms/agents": "sales.agent.read",
};

export function roleCanSee(href: string, role: string, capabilities: readonly string[] | undefined) {
  const capability = NAV_CAPABILITY[href];
  // The manifest narrows the role rules below, it does not replace them. An API
  // that has not shipped effectiveAccess yet sends no capabilities, and treating
  // that as "denied" would leave the owner staring at an empty sidebar.
  if (capability && capabilities?.length && !capabilities.includes(capability)) return false;
  // Shift & cash is scoped to the outlet staff who actually run a drawer at
  // their assigned bar or restaurant, not owner, manager, front desk or a
  // supervisor covering multiple outlets.
  if (href === "/owner/nrms/shift") return role === "BAR" || role === "RESTAURANT";
  // The breakfast list is a front office to restaurant handover, so both sides
  // of that handover can open it, plus the manager who covers for either.
  if (href === "/owner/nrms/breakfast") return ["OWNER", "MANAGER", "FRONT_DESK", "RESTAURANT"].includes(role);
  if (role === "OWNER") return true;
  // Sales channels stays owner-only, like Revenue and Reports: its API is
  // requireRole("OWNER") and it exposes commission and net payout figures.
  if (role === "MANAGER") return ["/owner/nrms", "/owner/nrms/sales-performance", "/owner/nrms/inquiries", "/owner/nrms/groups", "/owner/nrms/orders", "/owner/nrms/tables", "/owner/nrms/performance", "/owner/nrms/housekeeping", "/owner/nrms/outlets", "/owner/nrms/stock", "/owner/nrms/stock/items", "/owner/nrms/qr-codes", "/owner/nrms/staff", "/owner/nrms/agents", "/owner/nrms/calendar", "/owner/nrms/finance"].includes(href);
  if (role === "OUTLET_SUPERVISOR") return ["/owner/nrms/orders", "/owner/nrms/tables", "/owner/nrms/performance", "/owner/nrms/outlets", "/owner/nrms/stock"].includes(href);
  // The storekeeper owns the goods, not the floor or the till.
  if (role === "STOREKEEPER") return href === "/owner/nrms/stock";
  // Group business is the sales role's own work: they hold sales.group.manage
  // and reservation.read. Reading a block list and shaping a group are both
  // open to them server side; the group master folio money operations are
  // guarded separately and stay closed.
  // "/owner/nrms" is the workspace home, and it is composed per role: a front
  // desk for the roles that work arrivals, a sales pipeline for this one. Every
  // role listed here holds property.overview.read, and each landed on that URL
  // on entering NRMS already; until now none of them had a link back to it.
  if (role === "SALES_EXECUTIVE") return ["/owner/nrms", "/owner/nrms/sales-performance", "/owner/nrms/sales-rates", "/owner/nrms/controls?section=guest", "/owner/nrms/inquiries", "/owner/nrms/reservations", "/owner/nrms/groups", "/owner/nrms/agents", "/owner/nrms/calendar"].includes(href);
  if (role === "FRONT_DESK") return ["/owner/nrms", "/owner/nrms/inquiries", "/owner/nrms/groups", "/owner/nrms/orders", "/owner/nrms/housekeeping", "/owner/nrms/calendar", "/owner/nrms/finance"].includes(href);
  // Bar and restaurant staff: their floor, their outlet's stock, performance and shift.
  return ["/owner/nrms/orders", "/owner/nrms/tables", "/owner/nrms/performance", "/owner/nrms/stock", "/owner/nrms/shift"].includes(href);
}
