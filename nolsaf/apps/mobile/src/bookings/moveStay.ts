import { apiRequest } from "../lib/apiClient";

/** Moving a paid stay when its host cannot take the guest. NoLSAF's rules pick the places, the guest picks one. Same steps as the website (components/account/StayMove.tsx). */
export type MovePlaceLooks = { title: string; type: string; area: string; photo: string | null; slug: string; km: number; room: string | null; listTotal: number; refund: number };
export type MovePlace = MovePlaceLooks & { key: string; /** The host has to say yes first. */ asksHost: boolean };
export type MoveStage = "ASKING" | "DISPUTED" | "CHOOSE" | "NEW_HOST" | "OFFERED" | "READY" | "REFUND";
export type MoveParty = { guests: number; children: number };
export type OpenMove = { stage: MoveStage; startedBy: "GUEST" | "OWNER" | "NOLSAF"; from: string; startedAt: string; paid: number; until: string | null; party: MoveParty; canStop: boolean; canChange: boolean; offer: MovePlaceLooks | null };
export type StayMove = { stage: "NONE"; canStart: boolean; tooOften: boolean } | OpenMove;
export type MoveWhy = "HOST_SAID_NO" | "CLOSED" | "NOT_AS_BOOKED";
export type MoveStep =
  | { action: "START"; why: MoveWhy; note: string }
  | ({ action: "CHOOSE"; key: string } & MoveParty)
  | ({ action: "NONE"; note: string } & MoveParty)
  | { action: "AGREE" | "DECLINE" | "CHANGE" | "STOP" };
export type MovedFrom = { title: string; at: string | null; back?: number; backSent?: boolean };
/** What the move page needs of the booking itself. */
export type MoveBooking = {
  id: number; bookingReference?: string | null; status: string; checkIn: string; checkOut: string; photo?: string | null; propertySlug?: string | null; movedFrom?: MovedFrom | null;
  code?: { codeVisible?: string | null; code?: string | null; status?: string | null } | null;
  property?: { id: number; title?: string | null; district?: string | null; regionName?: string | null } | null;
};

const at = (reference: string) => `/api/customer/bookings/${encodeURIComponent(reference)}`;
export const fetchMoveBooking = (token: string, reference: string) => apiRequest<MoveBooking>(at(reference), { token });
export const fetchMove = (token: string, reference: string) => apiRequest<StayMove>(`${at(reference)}/move`, { token });
export const fetchMovePlaces = (token: string, reference: string, { guests, children }: MoveParty) => apiRequest<{ places: MovePlace[] }>(`${at(reference)}/move/places?guests=${guests}&children=${children}`, { token }).then(({ places }) => places);
export const sendMove = (token: string, reference: string, step: MoveStep) => apiRequest<{ moved: boolean }>(`${at(reference)}/move`, { token, method: "POST", body: step });

/** Somebody else has to answer: the page looks again by itself. */
export const moveWaits = (move: StayMove | null) => Boolean(move && ["ASKING", "DISPUTED", "NEW_HOST", "READY"].includes(move.stage));

/** Where the guest is on the road between the two places: 0 the old door, 1 the new one. */
export const moveReach = (stage: MoveStage | "DONE") => ({ ASKING: 0, DISPUTED: 0, REFUND: 0, CHOOSE: 0.34, OFFERED: 0.5, NEW_HOST: 0.66, READY: 0.86, DONE: 1 })[stage];

export const kmAway = (km: number) => (km < 0.1 ? "Next door" : `${km.toFixed(1)} km away`);
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" });
/** Until when a host may answer. Past it, nobody is told a time that has gone. */
export function moveWait(until: string | null, now = Date.now()): { late: boolean; by: string; left: string } | null {
  const end = until ? Date.parse(until) : NaN;
  if (Number.isNaN(end)) return null;
  const minutes = Math.ceil((end - now) / 60_000);
  return { late: minutes <= 0, by: `${clock(until!)} EAT`, left: minutes <= 0 ? "" : minutes < 60 ? `${minutes} min left` : `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min ` : ""}left` };
}

export type PlaceSort = "best" | "near" | "back";
export const sortPlaces = (places: MovePlace[], by: PlaceSort) => (by === "best" ? places : [...places].sort((a, b) => (by === "near" ? a.km - b.km : b.refund - a.refund)));
