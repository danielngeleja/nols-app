import { apiRequest } from "../lib/apiClient";
import type { EventMark, EventOffer, Runner } from "./eventEntry";
import type { TicketsPage } from "./tickets";
import type { Drive, EventListItem, EventPage, EventStays, Nights } from "./types";

/** Every event still to come, soonest first; those without dates come last. */
export async function fetchEvents(): Promise<EventListItem[]> {
  const { items } = await apiRequest<{ items?: EventListItem[] }>("/api/public/event-stays", { timeoutMs: 15_000 });
  return Array.isArray(items) ? items : [];
}

const path = (slug: string) => `/api/public/event-stays/${encodeURIComponent(slug)}`;
const query = (values: Record<string, string | null | undefined>) => {
  const said = Object.entries(values).flatMap(([key, value]) => (value ? [`${key}=${encodeURIComponent(value)}`] : []));
  return said.length ? `?${said.join("&")}` : "";
};

/** One event: its days, who is behind it, and the nights to start from. */
export const fetchEventPage = (slug: string, city?: string | null) => apiRequest<EventPage>(`${path(slug)}${query({ city })}`, { timeoutMs: 15_000 });
/** The places with a free room on those nights. */
export const fetchEventStays = (slug: string, nights: Nights, city?: string | null) => apiRequest<EventStays>(`${path(slug)}/stays${query({ ...nights, city })}`, { timeoutMs: 20_000 });
/** The road from a place to the venue. */
export const fetchEventDrive = (slug: string, stay: string, city?: string | null) => apiRequest<Drive>(`${path(slug)}/stays/${encodeURIComponent(stay)}/drive${query({ city })}`, { timeoutMs: 15_000 });

/** The entries this stay may add on these nights, or null when it hosts no event then. A failed ask throws, so nobody books without an entry by accident. */
export async function fetchEventOffer(ask: { propertyId: number; checkIn: string; checkOut: string; rooms: number; guests: number; room: string | null }): Promise<EventOffer | null> {
  const { event } = await apiRequest<{ event?: EventOffer | null }>(`/api/public/event-entries/offer${query({ property: String(ask.propertyId), checkIn: ask.checkIn, checkOut: ask.checkOut, rooms: String(ask.rooms), guests: String(ask.guests), room: ask.room })}`, { timeoutMs: 15_000 });
  return event ?? null;
}
/** The event this place hosts, if any. */
export async function fetchEventMark(propertyId: number): Promise<EventMark | null> {
  const { event } = await apiRequest<{ event?: EventMark | null }>(`/api/public/event-entries/mark${query({ property: String(propertyId) })}`, { timeoutMs: 10_000 });
  return event ?? null;
}

const entries = (order: string) => `/api/public/event-entries/${encodeURIComponent(order)}`;
/** The tickets of one booking, a QR for each runner. */
export const fetchTickets = (order: string, token: string | null) => apiRequest<TicketsPage>(entries(order), { token, timeoutMs: 15_000 });
/** Another runner takes the entry. A new name gets a new code, and the old one stops working. */
export const changeRunner = (order: string, code: string, runner: Runner, token: string | null) => apiRequest(`${entries(order)}/entries/${encodeURIComponent(code)}`, { method: "PUT", token, body: runner, timeoutMs: 20_000 });
/** Gives one entry back for its money. The stay does not change. */
export const giveBackEntry = (order: string, code: string, token: string | null) => apiRequest(`${entries(order)}/entries/${encodeURIComponent(code)}/return`, { method: "POST", token, timeoutMs: 20_000 });
