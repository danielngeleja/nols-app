"use client";
import { usePathname } from "next/navigation";
import { useState, useEffect } from "react";
import { Archive, BadgeCheck, BarChart3, BedDouble, Bell, Building2, Calendar, CalendarDays, CalendarRange, CheckCircle2, Clock, FileText, HandHeart, LayoutDashboard, LayoutGrid, LogIn, LogOut, PartyPopper, PlusSquare, Receipt, ShieldCheck, Star, Users, Wallet } from "lucide-react";
import apiClient from "@/lib/apiClient";
import type { OwnerStayCounts } from "@/lib/useOwnerStayCounts";
import SideMenu, { type SideItem, type SideSection } from "./SideMenu";

const api = apiClient;

/** Room availability (and its floor plan) is daily front-desk work, not property setup. */
function isFrontDeskPath(path: string) {
  return (
    path === "/owner/bookings" ||
    path === "/owner/event-requests" ||
    path.startsWith("/owner/bookings/") ||
    path === "/owner/properties/availability" ||
    /^\/owner\/properties\/[^/]+\/(availability|layout)(\/|$)/.test(path)
  );
}

/**
 * The owner side menu, drawn by the same SideMenu as the admin one. `slim`
 * shows icons only; `floating` is the slim menu opened by the pointer.
 */
export default function OwnerSidebar({ slim = false, floating = false, unreadCount = 0, stays }: { slim?: boolean; floating?: boolean; unreadCount?: number; stays: OwnerStayCounts }) {
  const path = usePathname() || "";
  const [hasApprovedEventHire, setHasApprovedEventHire] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const { data } = await api.get("/api/owner/event-hire/approved", { signal: controller.signal, timeout: 10000 });
        if (!controller.signal.aborted) setHasApprovedEventHire((Array.isArray(data?.items) && data.items.length > 0) || data?.hasBookings === true);
      } catch {
        if (!controller.signal.aborted) setHasApprovedEventHire(false);
      }
    };
    void load();
    const onFocus = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", onFocus);
    return () => { controller.abort(); window.removeEventListener("focus", onFocus); };
  }, [path]);

  // Partner confirmations: shown once an owner has ever been asked, with the
  // number still waiting for their answer.
  const [partnerConfirmations, setPartnerConfirmations] = useState<{ pending: number; answered: number }>({ pending: 0, answered: 0 });
  useEffect(() => {
    let mounted = true;
    let stopped = false;
    const fetchConfirmations = async () => {
      if (!mounted || stopped) return;
      try {
        const { data } = await api.get("/api/owner/sales-confirmations/count", { timeout: 10000 });
        if (mounted) setPartnerConfirmations({ pending: Number(data?.pending ?? 0), answered: Number(data?.answered ?? 0) });
      } catch (err: any) {
        const status = err?.response?.status;
        if (status === 401 || status === 403) stopped = true;
      }
    };
    void fetchConfirmations();
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") void fetchConfirmations();
    }, 5 * 60_000);
    const onChanged = () => void fetchConfirmations();
    window.addEventListener("nols:partner-confirmations-changed", onChanged);
    return () => {
      mounted = false;
      clearInterval(intervalId);
      window.removeEventListener("nols:partner-confirmations-changed", onChanged);
    };
  }, []);

  // A sponsored event near one of the owner's places (docs/SPONSORED_EVENTS_STRATEGY.md),
  // with how many places have not answered. Hidden when there is none.
  const [hosting, setHosting] = useState<{ waiting: number; any: boolean }>({ waiting: 0, any: false });
  useEffect(() => {
    let mounted = true;
    const read = () => api.get("/api/owner/programmes/count", { timeout: 10000 })
      .then(({ data }) => { if (mounted) setHosting({ waiting: Number(data?.waiting ?? 0), any: Boolean(data?.any) }); })
      .catch(() => undefined);
    void read();
    window.addEventListener("nols:programmes-changed", read);
    return () => { mounted = false; window.removeEventListener("nols:programmes-changed", read); };
  }, []);

  // Long stays (docs/LONG_STAY_RENTALS.md): shown only to owners NoLSAF switched on.
  const [longStaysOn, setLongStaysOn] = useState(false);
  useEffect(() => {
    let mounted = true;
    api.get("/api/owner/long-stay/eligibility", { timeout: 10000 })
      .then(({ data }) => { if (mounted) setLongStaysOn(Boolean(data?.granted)); })
      .catch(() => undefined);
    return () => { mounted = false; };
  }, []);

  // Guest reviews still waiting for the owner's public reply.
  const [unansweredReviews, setUnansweredReviews] = useState(0);
  useEffect(() => {
    let mounted = true;
    let stopped = false;
    const fetchReviews = async () => {
      if (!mounted || stopped) return;
      try {
        const { data } = await api.get("/api/owner/reviews/count", { timeout: 10000 });
        if (mounted) setUnansweredReviews(Number(data?.unanswered ?? 0));
      } catch (err: any) {
        const status = err?.response?.status;
        if (status === 401 || status === 403) stopped = true;
      }
    };
    void fetchReviews();
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") void fetchReviews();
    }, 5 * 60_000);
    const onChanged = () => void fetchReviews();
    window.addEventListener("nols:owner-reviews-changed", onChanged);
    return () => {
      mounted = false;
      clearInterval(intervalId);
      window.removeEventListener("nols:owner-reviews-changed", onChanged);
    };
  }, []);

  // Listings with NoLSAF for approval.
  const [awaitingApproval, setAwaitingApproval] = useState(0);
  useEffect(() => {
    let mounted = true;
    let stopped = false;
    const fetchAwaiting = async () => {
      if (!mounted || stopped) return;
      try {
        const { data } = await api.get("/api/owner/properties/mine", { params: { status: "PENDING", pageSize: 1 }, timeout: 10000 });
        if (mounted) setAwaitingApproval(Number(data?.total ?? 0));
      } catch (err: any) {
        const status = err?.response?.status;
        if (status === 401 || status === 403) stopped = true;
      }
    };
    void fetchAwaiting();
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") void fetchAwaiting();
    }, 5 * 60_000);
    const onChanged = () => void fetchAwaiting();
    window.addEventListener("nols:owner-listings-changed", onChanged);
    window.addEventListener("nols:owner-notification-arrived", onChanged);
    return () => {
      mounted = false;
      clearInterval(intervalId);
      window.removeEventListener("nols:owner-listings-changed", onChanged);
      window.removeEventListener("nols:owner-notification-arrived", onChanged);
    };
  }, []);

  const showPartnerConfirmations = path === "/owner/partner-confirmations" || partnerConfirmations.pending > 0 || partnerConfirmations.answered > 0;

  const frontDesk: SideItem[] = [
    { href: "/owner/bookings/validate", label: "Check in a guest", Icon: LogIn },
    { href: "/owner/bookings/checked-in", label: "Guests in house", Icon: CheckCircle2, calm: true },
    { href: "/owner/bookings/check-out", label: "Departures", Icon: LogOut },
    { href: "/owner/properties/availability", label: "Room availability", Icon: CalendarDays, match: (p) => /^\/owner\/properties\/[^/]+\/(availability|layout)(\/|$)/.test(p) },
    ...(process.env.NEXT_PUBLIC_EVENT_HIRE_REQUESTS_ENABLED === "true" ? [{ href: "/owner/event-requests", label: "Event requests", Icon: CalendarRange }] : []),
    { href: "/owner/bookings", label: "All bookings", Icon: BadgeCheck },
    { href: "/owner/bookings/checked-out", label: "Check-out history", Icon: Archive },
  ];
  const longStays: SideItem[] = [
    { href: "/owner/long-stays", label: "Long-stay actions", Icon: Clock },
    { href: "/owner/long-stays/bookings", label: "Bookings", Icon: FileText, match: (p) => /^\/owner\/long-stays\/tn_[^/]+$/.test(p) },
    { href: "/owner/long-stays/homes", label: "Homes & availability", Icon: Building2 },
    { href: "/owner/long-stays/payments", label: "Payments & payouts", Icon: Wallet },
    { href: "/owner/long-stays/support", label: "Problems & support", Icon: HandHeart },
  ];
  const groupStays: SideItem[] = [
    { href: "/owner/group-stays", label: "Assigned to me", Icon: Users },
    { href: "/owner/group-stays/claims", label: "Open to claim", Icon: HandHeart },
    { href: "/owner/group-stays/claims/my-claims", label: "My claims", Icon: FileText },
  ];
  const properties: SideItem[] = [
    { href: "/owner/properties/approved", label: "My properties", Icon: Building2 },
    ...(hasApprovedEventHire ? [{ href: "/owner/properties/events", label: "Hired events", Icon: PartyPopper }] : []),
    { href: "/owner/properties/pending", label: "Awaiting approval", Icon: FileText, calm: true },
    { href: "/owner/properties/add", label: "Add a property", Icon: PlusSquare },
  ];
  const payouts: SideItem[] = [
    { href: "/owner/payouts", label: "Overview", Icon: LayoutGrid },
    { href: "/owner/payouts/in-progress", label: "In progress", Icon: Clock },
    { href: "/owner/payouts/history", label: "History", Icon: Receipt },
    { href: "/owner/payouts/account", label: "Payout account", Icon: Wallet },
    { href: "/owner/payouts/older-claims", label: "Older claims", Icon: Archive },
    { href: "/owner/reports/overview", label: "Reports", Icon: BarChart3, also: ["/owner/reports"] },
  ];

  const sections: SideSection[] = [
    {
      title: null,
      rows: [
        { href: "/owner", label: "Dashboard", Icon: LayoutDashboard },
        { href: "/owner/notifications", label: "Inbox", Icon: Bell, waiting: unreadCount },
        { href: "/owner/reviews", label: "Guest reviews", Icon: Star, waiting: unansweredReviews },
        ...(showPartnerConfirmations ? [{ href: "/owner/partner-confirmations", label: "Confirm Partner", Icon: ShieldCheck, waiting: partnerConfirmations.pending }] : []),
        ...(hosting.any || path === "/owner/programmes" ? [{ href: "/owner/programmes", label: "Host an event", Icon: PartyPopper, waiting: hosting.waiting }] : []),
        // NRMS opens its own workspace.
        { href: "/owner/nrms", label: "NRMS workspace", Icon: BedDouble },
      ],
    },
    {
      title: "Guests",
      rows: [
        { href: "/owner/bookings/checked-in", label: "Front desk", Icon: Calendar, active: isFrontDeskPath, waiting: stays.leaving, pages: frontDesk },
        ...(longStaysOn ? [{ href: "/owner/long-stays", label: "Long stays", Icon: CalendarRange, pages: longStays }] : []),
        { href: "/owner/group-stays", label: "Group stays", Icon: Users, pages: groupStays },
      ],
    },
    {
      title: "Business",
      rows: [
        { href: "/owner/properties/approved", label: "Properties", Icon: Building2, active: (p) => !isFrontDeskPath(p) && (p === "/owner/properties" || p.startsWith("/owner/properties/")), waiting: awaitingApproval, calm: true, pages: properties },
        { href: "/owner/payouts", label: "My Payouts", Icon: Wallet, also: ["/owner/revenue", "/owner/reports"], pages: payouts },
      ],
    },
  ];

  return (
    <SideMenu
      sections={sections}
      waitingAt={{ "/owner/bookings/checked-in": stays.inHouse, "/owner/bookings/check-out": stays.leaving, "/owner/properties/pending": awaitingApproval }}
      root="/owner"
      label="Owner pages"
      first="Front desk"
      slim={slim}
      floating={floating}
    />
  );
}
