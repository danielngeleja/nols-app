// Everything a guest books, as trips that stand at one stop of the same line.

const EAT = "Africa/Dar_es_Salaam";
/** Whole days since 1970 for the Tanzania date of a moment. */
export const dayOf = (at: string | number) => Math.round(Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: EAT }).format(new Date(at))) / 86_400_000);
export const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: EAT, ...(Math.abs(dayOf(at) - dayOf(Date.now())) > 300 ? { year: "numeric" } : {}) });
const tidy = (v?: string | null) => String(v || "").replace(/[-_]+/g, " ").trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
/** "3 weeks ago". */
export const ago = (at: string) => {
  const days = Math.max(0, dayOf(Date.now()) - dayOf(at)), said = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"} ago`;
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : days < 14 ? said(days, "day") : days < 60 ? said(Math.round(days / 7), "week") : days < 365 ? said(Math.round(days / 30.4), "month") : said(Math.floor(days / 365), "year");
};
export const leftOf = (until: number, now = Date.now()) => { const min = Math.max(0, Math.ceil((until - now) / 60_000)); return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`; };

export type Kind = "stay" | "ride" | "group" | "tour";
export type StopKey = "saved" | "owed" | "ahead" | "now" | "done";
export type Trip = {
  kind: Kind; title: string; photo?: string | null; from: string | null; to?: string | null; href: string;
  /** The place's own page, to book it again. */
  place?: string | null;
  moving?: boolean; rate?: boolean;
  /** Unpaid: when it is released. */
  until?: number | null;
};
export type Travel = Record<StopKey, Trip[]> & { savedTotal: number; arranging: number };
export const NO_TRAVEL: Travel = { saved: [], owed: [], ahead: [], now: [], done: [], savedTotal: 0, arranging: 0 };

type Lists = Record<"stays" | "rides" | "groups" | "tours" | "saved", PromiseSettledResult<any>>;
const items = (r: PromiseSettledResult<any>): any[] => (r.status === "fulfilled" && Array.isArray(r.value?.data?.items) ? r.value.data.items : []);
const at = (iso?: string | null) => (iso ? Date.parse(iso) : 0);

/** Puts each trip at its stop. A list that did not load is left out. */
export function travelFrom(lists: Lists, now = Date.now()): Travel {
  const today = dayOf(now), out: Travel = { saved: [], owed: [], ahead: [], now: [], done: [], savedTotal: 0, arranging: 0 };
  const ref = encodeURIComponent, payable = (one: any) => one.draftExpiryStatus === "ACTIVE" && at(one.draftExpiresAt) > now;

  for (const b of items(lists.stays)) {
    const page = `/account/bookings/${ref(b.bookingReference)}`;
    const trip: Trip = { kind: "stay", title: b.property.title, photo: b.property.photo, from: b.checkIn, to: b.checkOut, href: page, place: b.property.slug ? `/public/properties/${ref(b.property.slug)}` : null };
    if (b.dashboardBucket !== "PAID") { if (payable(b)) out.owed.push({ ...trip, until: at(b.draftExpiresAt), href: b.invoiceId && b.invoiceAccessToken ? `/public/booking/payment?invoiceId=${ref(String(b.invoiceId))}&accessToken=${ref(String(b.invoiceAccessToken))}` : "/account/bookings" }); }
    else if (b.status === "CHECKED_OUT" || dayOf(b.checkOut) < today) out.done.push({ ...trip, rate: b.reviewState === "CAN_REVIEW" });
    else if (b.status === "CHECKED_IN") out.now.push(trip);
    else out.ahead.push({ ...trip, moving: Boolean(b.moving), href: b.moving ? `${page}#move` : page });
  }
  for (const r of items(lists.rides)) {
    const trip: Trip = { kind: "ride", title: `Ride to ${r.property?.title || tidy(r.toWard || r.toDistrict || r.toRegion) || "your stay"}`, from: r.scheduledDate, href: `/account/rides/${ref(r.rideReference)}` };
    if (r.status === "COMPLETED") out.done.push(trip);
    else if (r.status === "IN_PROGRESS") out.now.push(trip);
    else if (!["CANCELED", "CANCELLED", "PAYMENT_PENDING", "EXPIRED", "FAILED"].includes(r.status) && dayOf(r.scheduledDate) >= today) out.ahead.push(trip);
  }
  for (const g of items(lists.groups)) {
    const trip: Trip = { kind: "group", title: `Group stay in ${tidy(g.request?.toDistrict || g.request?.toRegion) || "Tanzania"}`, from: g.checkIn, to: g.checkOut, href: "/account/group-stays" };
    if (g.status === "AWAITING_DEPOSIT") { if (!(at(g.depositDueAt) && at(g.depositDueAt) <= now)) out.owed.push({ ...trip, until: at(g.depositDueAt) || null, href: `/account/group-stays/${ref(g.groupStayReference)}/deposit` }); }
    else if (g.status === "COMPLETED") out.done.push(trip);
    else if (g.status === "CONFIRMED" && g.checkIn && dayOf(g.checkOut || g.checkIn) >= today) (dayOf(g.checkIn) < today ? out.now : out.ahead).push(trip);
    else if (["PENDING", "REVIEWING", "PROCESSING"].includes(g.status) && g.isValid) out.arranging += 1;
  }
  for (const t of items(lists.tours)) {
    const trip: Trip = { kind: "tour", title: t.title, from: t.startDate, to: t.endDate, href: `/account/tour-packages/${ref(t.tourReference)}` };
    if (t.dashboardBucket === "DRAFT") { if (payable(t)) out.owed.push({ ...trip, until: at(t.draftExpiresAt) }); }
    else if (t.dashboardBucket === "COMPLETED") out.done.push(trip);
    else if (t.dashboardBucket === "ACTIVE_TIMELINE") (t.endDate && dayOf(t.endDate) < today ? out.done : out.now).push(trip);
    else if (t.startDate && dayOf(t.startDate) >= today) out.ahead.push(trip);
  }
  out.saved = items(lists.saved).filter((p) => p.slug).map((p): Trip => ({ kind: "stay", title: p.title, photo: p.primaryImage, from: null, href: `/public/properties/${ref(p.slug)}` }));
  out.savedTotal = lists.saved.status === "fulfilled" ? Number(lists.saved.value?.data?.total) || out.saved.length : 0;
  out.owed.sort((a, b) => (a.until || Infinity) - (b.until || Infinity));
  // A stay being moved needs an answer, so it comes before one that is only near.
  out.ahead.sort((a, b) => Number(Boolean(b.moving)) - Number(Boolean(a.moving)) || at(a.from) - at(b.from));
  out.done.sort((a, b) => at(b.to || b.from) - at(a.to || a.from));
  return out;
}

/** "4 to 8 Jan" said simply. */
export const datesOf = (trip: Trip) => (!trip.from ? "" : trip.to && dayOf(trip.to) !== dayOf(trip.from) ? `${day(trip.from)} to ${day(trip.to)}` : day(trip.from));

export type Lead = { label: string; big: string; says: Array<{ text: string; warm?: boolean }>; href: string; button: string; again?: string };
/** The one figure that matters now, facing the way to act on it. */
export function leadOf(t: Travel, now = Date.now()): Lead {
  const [owed] = t.owed, [on] = t.now, [next, then] = t.ahead, last = t.done.find((trip) => trip.kind !== "ride") ?? t.done[0], says: Lead["says"] = [];
  const after = (trip?: Trip) => { if (trip) says.push({ text: `Then ${trip.kind === "ride" ? trip.title.replace("Ride", "a ride") : trip.title}, ${datesOf(trip)}.` }); };
  if (next?.moving) return { label: "Your stay is being moved", big: next.title, says: [{ text: `Same dates, ${datesOf(next)}, and nothing more to pay.`, warm: true }], href: next.href, button: "See options" };
  if (owed) {
    says.push({ text: `${owed.title}${owed.from ? `, ${datesOf(owed)}` : ""}. It is released if it is not paid.`, warm: true });
    if (t.owed.length > 1) says.push({ text: `${t.owed.length - 1} more ${t.owed.length === 2 ? "waits" : "wait"} for your payment.`, warm: true }); else after(on ?? next);
    return { label: "Left to pay", big: owed.until ? leftOf(owed.until, now) : "Deposit", says, href: owed.href, button: "Pay now" };
  }
  if (on) { says.push({ text: on.to ? `Until ${day(on.to)}.` : "Happening today." }); after(next); return { label: on.kind === "tour" ? "You are on tour" : on.kind === "ride" ? "You are on the way" : "You are staying at", big: on.title, says, href: on.href, button: "Open" }; }
  if (next?.from) {
    const away = dayOf(next.from) - dayOf(now);
    says.push({ text: `${next.title}, ${datesOf(next)}.` }); after(then);
    return { label: "Your next trip", big: away > 1 ? `In ${away} days` : away === 1 ? "Tomorrow" : away === 0 ? "Today" : "Not checked in yet", says, href: next.href, button: next.kind === "stay" ? "Open my pass" : "Open" };
  }
  if (t.arranging) says.push({ text: `${t.arranging === 1 ? "One group stay is" : `${t.arranging} group stays are`} being arranged for you.` });
  if (last?.to || last?.from) {
    says.unshift({ text: `${last.title}, ${datesOf(last)}.` });
    const unrated = t.done.find((trip) => trip.rate);
    if (unrated) says.push({ text: `${unrated.title} waits for your rating.`, warm: true });
    return { label: "Your last trip", big: ago((last.to || last.from)!), says: says.slice(0, 2), href: "/public/properties", button: "Find a place", again: last.place ?? undefined };
  }
  if (!says.length) says.push({ text: "Book a place, and every step of the trip stands here." });
  return { label: "Your next trip", big: "Where to next?", says, href: "/public/properties", button: "Find a place" };
}
