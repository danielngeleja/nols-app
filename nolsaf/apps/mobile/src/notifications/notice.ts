import type { NotificationItem } from "./types";

export type NoticeKind = "signIn" | "stay" | "longStay" | "group" | "tour" | "ride" | "event" | "cancel" | "home" | "welcome" | "other";
export type NoticeWay = { screen: string; params?: object; label: string } | { link: string; label: string } | null;

/** The screens a message from the server may open. */
const OPENS = new Set(["MyBookings", "TravellerGroups", "TourDetail", "GroupStayDetail", "RideDetail", "CancelBooking", "SafetyCenter"]);

export function noticeKind({ title, type, meta }: NotificationItem): NoticeKind {
  const kind = String(meta?.notificationKind || "");
  const screen = String(meta?.action?.screen || "");
  if (/new sign-in/i.test(title)) return "signIn";
  if (type === "home_request") return "home";
  if (kind.startsWith("long_stay")) return "longStay";
  if (kind.startsWith("event_hire") || /^event (hire|request)/i.test(title)) return "event";
  if (type === "cancellation" || kind.startsWith("cancellation") || screen === "CancelBooking") return "cancel";
  if (kind.startsWith("group_stay") || screen === "GroupStayDetail") return "group";
  if (type === "ride" || screen === "RideDetail") return "ride";
  if (kind.startsWith("tour") || kind === "document_concern" || screen === "TourDetail" || screen === "TravellerGroups") return "tour";
  if (kind.startsWith("karibu")) return "welcome";
  return type === "booking" || screen === "MyBookings" || kind.startsWith("booking") ? "stay" : "other";
}

/** Only pages of our own website, never an address a message brings along. */
const ownPage = (link: unknown): link is string => typeof link === "string" && /^\/(account|public)\/[\w\-/.?=&%]*$/.test(link) && !/\/\/|\.\./.test(link);

/** Where the message leads: its own screen, else the page its kind belongs to. */
export function noticeWay(item: NotificationItem): NoticeWay {
  const action = item.meta?.action, stay = item.meta?.bookingReference;
  // A stay on its way to another place has a page of its own.
  if (typeof stay === "string" && /^bk_/.test(stay) && /^booking_(move_|relocated$)/.test(String(item.meta?.kind || ""))) return { screen: "MoveStay", params: { reference: stay }, label: item.meta.kind === "booking_relocated" ? "See my new place" : "See the move" };
  if (OPENS.has(String(action?.screen || ""))) {
    return { screen: String(action.screen), params: action.params && typeof action.params === "object" ? action.params : undefined, label: "Open it" };
  }
  switch (noticeKind(item)) {
    case "signIn": return { screen: "AccountSecurity", params: { mode: "sessions" }, label: "See my devices" };
    case "longStay": return { screen: "MyLongStays", label: "Open my long stays" };
    case "group": return { screen: "MyGroupStays", label: "Open my group stays" };
    case "cancel": return { screen: "MyCancellations", label: "Open my cancellations" };
    case "home": return { screen: "HomeRequest", label: "See the answer" };
    case "ride": return { screen: "MyRides", label: "Open my rides" };
    case "tour": return { screen: "MyTours", label: "Open my tours" };
    case "stay": return { screen: "MyBookings", label: "Open my bookings" };
    case "welcome": return { screen: "KaribuStory", label: "Open my story" };
    default: {
      const link = item.meta?.href ?? item.meta?.link;
      return ownPage(link) ? { link, label: "Open on our website" } : null;
    }
  }
}

const EAT = "Africa/Dar_es_Salaam";
const dayOf = (date: Date) => date.toLocaleDateString("en-GB", { timeZone: EAT, day: "numeric", month: "short", year: "numeric" });

export function noticeTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("en-GB", { timeZone: EAT, hour: "2-digit", minute: "2-digit" });
}

/** Newest first, under the day each one came. */
export function noticeDays<T extends { createdAt: string }>(items: T[], now = Date.now()): Array<{ title: string; data: T[] }> {
  const today = dayOf(new Date(now)), yesterday = dayOf(new Date(now - 86_400_000)), year = today.slice(-4);
  const days: Array<{ title: string; data: T[] }> = [];
  for (const item of items) {
    const date = new Date(item.createdAt);
    const day = Number.isNaN(date.getTime()) ? "Earlier" : dayOf(date);
    const title = day === today ? "Today" : day === yesterday ? "Yesterday" : day.endsWith(` ${year}`) ? day.slice(0, -5) : day;
    const last = days[days.length - 1];
    if (last?.title === title) last.data.push(item);
    else days.push({ title, data: [item] });
  }
  return days;
}
