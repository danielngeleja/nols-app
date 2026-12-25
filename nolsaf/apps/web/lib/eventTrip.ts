/**
 * The nights and the group chosen on an event page, kept in this tab. The event page and the
 * group request read and write the same record, so a change on one shows on the other.
 */
import { eventReturn } from "./propertyNavigation";

export type EventTrip = { checkIn?: string; checkOut?: string; people?: number };
type Store = Pick<Storage, "getItem" | "setItem">;

const box = (): Store | null => { try { return window.sessionStorage; } catch { return null; } };
/** One record for each event and city; who shared the link makes no difference. */
const keyOf = (eventHref: string) => {
  const [path, search] = eventHref.split("?");
  return `nolsaf:event-trip:${path}:${new URLSearchParams(search).get("city") ?? ""}`;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function readEventTrip(eventHref: string, store: Store | null = box()): EventTrip {
  try {
    const kept = JSON.parse(store?.getItem(keyOf(eventHref)) ?? "null") as Record<string, unknown> | null;
    const { checkIn, checkOut, people } = kept ?? {};
    return {
      ...(typeof checkIn === "string" && typeof checkOut === "string" && DAY.test(checkIn) && DAY.test(checkOut) && checkOut > checkIn ? { checkIn, checkOut } : {}),
      ...(typeof people === "number" && Number.isInteger(people) && people > 0 && people < 1000 ? { people } : {}),
    };
  } catch {
    return {};
  }
}

export function keepEventTrip(eventHref: string, change: EventTrip, store: Store | null = box()) {
  try { store?.setItem(keyOf(eventHref), JSON.stringify({ ...readEventTrip(eventHref, store), ...change })); } catch { /* private mode: the page still works */ }
}

/** Where to come back to after signing in. What was filled in is in the saved draft; only the way back to the event is carried. */
export function groupStayReturn(search: string): string {
  const event = eventReturn(search);
  return `/public/group-stays${event ? `?${new URLSearchParams({ returnTo: event })}` : ""}`;
}

/** Runs now, and again when the browser brings this page back as it was left: the other page may have changed the trip since. */
export function onEventTripShown(read: () => void) {
  const again = (event: PageTransitionEvent) => { if (event.persisted) read(); };
  read();
  window.addEventListener("pageshow", again);
  return () => window.removeEventListener("pageshow", again);
}
