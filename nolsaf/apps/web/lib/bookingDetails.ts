/**
 * What a guest typed on the booking page, kept while they sign in or register so nothing is typed twice.
 * It stays in this browser tab only, for two hours, and is never put in an address or sent anywhere.
 */
const STORE = "nolsaf:booking-details";
const KEEP_MS = 2 * 60 * 60 * 1000;
const confirmPath = "/public/booking/confirm";
const tourPath = "/public/booking/tour-confirm";

export type RideDetails = {
  vehicle: string; mode: string; presetId: string; address: string; lat: number | null; lng: number | null; confirmed: boolean;
  arrivalType: string; arrivalNumber: string; company: string; area: string; date: string; hour: string; minute: string;
};
export type GuestDetails = { name: string; phone: string; email: string; nationality: string; sex: string; ride: RideDetails | null; tour?: { date: string; airport: string } };
export type ChosenStay = { checkIn: string; checkOut: string | null; adults: number; children: number; pets: number; rooms: number };
/** `asked`: the guest left for sign in, rather than going on to pay. */
type Kept = { at: number; property: string; asked: boolean; guest: GuestDetails };
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function tab(): Store | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}

/** What a booking page is about: a stay, or one tour of one operator. */
export function bookingKey(params: { get(name: string): string | null }): string {
  const operator = params.get("agentKey"), tour = params.get("packageId");
  return params.get("property") || (operator && tour ? `tour:${operator}:${tour}` : "");
}

export function keepBookingDetails(property: string, guest: GuestDetails, asked: boolean, store = tab(), now = Date.now()): boolean {
  try {
    if (!store) return false;
    store.setItem(STORE, JSON.stringify({ at: now, property, asked, guest } satisfies Kept));
    return true;
  } catch { return false; }
}

/** The details kept for this property, or for any when none is named. Old or broken ones are removed. */
export function readBookingDetails(property?: string, store = tab(), now = Date.now()): Kept | null {
  try {
    const kept = JSON.parse(store?.getItem(STORE) ?? "null") as Kept | null;
    if (!kept) return null;
    if (!(now - kept.at >= 0 && now - kept.at < KEEP_MS) || typeof kept.guest?.name !== "string") { store?.removeItem(STORE); return null; }
    return property && kept.property !== property ? null : kept;
  } catch { return null; }
}

export function forgetBookingDetails(store = tab()) {
  try { store?.removeItem(STORE); } catch { /* storage blocked: nothing was kept */ }
}

/**
 * Lets two open tabs of this browser share the details of one booking. This tab asks when it has none and
 * answers when it does; nothing is written anywhere both could read later. Returns the way to stop.
 */
export function linkBookingTabs(next: string, store = tab()): (() => void) | undefined {
  const property = bookingKey(new URLSearchParams(next.split("?")[1]));
  if (!property || typeof BroadcastChannel === "undefined") return undefined;
  const line = new BroadcastChannel(STORE);
  line.onmessage = ({ data }) => {
    if (data?.property !== property) return;
    const kept = readBookingDetails(property, store);
    if (data.ask && kept) line.postMessage({ property, kept });
    else if (data.kept && !kept) {
      try { store?.setItem(STORE, JSON.stringify(data.kept)); } catch { /* storage blocked: the guest types again */ }
    }
  };
  if (!readBookingDetails(property, store)) line.postMessage({ property, ask: true });
  return () => line.close();
}

/** The booking page again, with the dates, people and room as they are now rather than as they first arrived. */
export function bookingReturnPath(search: string, stay: ChosenStay, room: { code: string | null; index: number | null }) {
  const params = new URLSearchParams(search);
  params.set("checkIn", stay.checkIn);
  params.set("checkOut", stay.checkOut ?? "");
  for (const key of ["adults", "children", "pets", "rooms"] as const) params.set(key, String(stay[key]));
  params.delete("roomCode");
  params.delete("roomIndex");
  if (room.code) params.set("roomCode", room.code);
  else if (room.index !== null) params.set("roomIndex", String(room.index));
  return `${confirmPath}?${params}`;
}

/** The tour booking page again, for as many travellers as chosen last. */
export function tourReturnPath(search: string, travelers: number) {
  const params = new URLSearchParams(search);
  params.set("travelers", String(travelers));
  return `${tourPath}?${params}`;
}

/** No account kind is named: an owner or a driver may book a stay too, and naming one would send them to their own workspace. */
export const accountHref = (mode: "login" | "register", next: string) => `/account/register?${new URLSearchParams({ mode, next })}`;
/** The owner security step, keeping the way back to a booking or a group request. */
export const secureAccountHref = (next: unknown) => `/account/secure-your-account${isBookingReturn(next) ? `?${new URLSearchParams({ next })}` : ""}`;
export const isBookingReturn = (next: unknown): next is string => typeof next === "string" && /^\/public\/(booking\/(tour-)?(confirm|payment)\?|group-stays(\?|$))/.test(next);

/** "28 to 30 Dec" and "2 nights, 2 guests" from the checkout address, for the ticket shown while the stay loads. */
export function stayInAddress(search: { get(name: string): string | null } | null | undefined): { main?: string; sub?: string } {
  const day = (name: string) => {
    const value = search?.get(name) ?? "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00Z`);
    const at = /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value) : new Date(NaN);
    // A full time is a moment: read its day in Tanzania, where the stay is.
    return Number.isNaN(at.getTime()) ? at : new Date(`${at.toLocaleDateString("en-CA", { timeZone: "Africa/Dar_es_Salaam" })}T00:00:00Z`);
  };
  const from = day("checkIn"), to = day("checkOut"), nights = Math.round((to.getTime() - from.getTime()) / 86_400_000);
  if (!(nights > 0)) return {};
  const text = (date: Date, withMonth: boolean) => date.toLocaleDateString("en-GB", { day: "numeric", ...(withMonth ? { month: "short" as const } : {}), timeZone: "UTC" });
  const sameMonth = from.getUTCMonth() === to.getUTCMonth() && nights < 32;
  const people = [search?.get("adults") || "1", search?.get("children") || "0"].reduce((sum, n) => sum + Math.max(0, Math.floor(Number(n)) || 0), 0) || 1;
  return { main: `${text(from, !sameMonth)} to ${text(to, true)}`, sub: `${nights} ${nights === 1 ? "night" : "nights"}, ${people} ${people === 1 ? "guest" : "guests"}` };
}
