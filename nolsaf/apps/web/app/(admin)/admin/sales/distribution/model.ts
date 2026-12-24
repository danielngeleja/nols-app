import type { Earning, LineKey, LineRow } from "./ServiceLines";

export type Outcomes = { completed: number; confirmed: number; unfinished: number; cancelled: number };
export type Reservations = { requested: number; active: number; closed: number; cancelled: number };
export type State = "LIVE" | "OFF" | "PAUSED" | "NOT_SHARED";
export type PartnerRow = { lines?: LineKey[]; tours?: { inCollection: number; opens: number; bookings: Outcomes }; name: string; agentCode: string; region: string | null; collection: State; pauseReason: string | null; collectionSize: number; collectionOpens: number; sessions: number; propertyOpens: number; bookings: Outcomes; reservations: Reservations; starts: number; conversion: number | null };
export type RegionRow = { region: string; partners: number; sharing: number; collectionOpens: number; propertyOpens: number; tourOpens?: number; starts: number };
export type SourceRow = { source: string; opens: number; propertyOpens: number; bookings: number; reservations: number; tourOpens?: number; tourBookings?: number };
export type Day = { day: string; collectionOpens: number; propertyOpens: number; bookings: number; reservations: number };
export type Wire = { from: number; to: number; people: number };
type Node = { people: number; paid: number };
export type Network = { partners: Array<Node & { label: string }>; channels: Array<Node & { source: string }>; services: Array<Node & { service: string }>; /** Partner to channel, then channel to service, by position. */ shared: Wire[]; opened: Wire[] };
export type Beat = { on: string; /** Came for the first time. */ fresh: number; back: number; paid: number };
/** Visitors are counted once each; bookings are counted by what became of them. */
export type People = {
  from: string; to: string; step: number; cut: boolean; line: Beat[]; network: Network;
  counts: { visited: number; viewed: number; booked: number; paid: number; finished: number; waiting: number; cancelled: number };
};
export type Report = {
  /** Missing or null when they could not be counted. */
  people?: People | null;
  days: number;
  lines?: LineRow[];
  earning?: Earning;
  summary: Outcomes & { tourOpens?: number; tourBookings?: number; tour?: Outcomes; partners: number; liveCollections: number; paused: number; sharingPartners: number; collectionOpens: number; visitorSessions: number; propertyOpens: number; referredBookings: number; referredReservations: number; tenancy: Reservations };
  trend: Day[]; sources: SourceRow[]; regions: RegionRow[]; partners: PartnerRow[];
};

export const n = (value: number) => Number(value || 0).toLocaleString("en-US");
export const total = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
export const STATE: Record<State, { label: string; tone: string }> = {
  LIVE: { label: "Live", tone: "bg-emerald-50 text-emerald-800" },
  OFF: { label: "Off by partner", tone: "bg-slate-100 text-slate-600" },
  PAUSED: { label: "Paused", tone: "bg-rose-50 text-rose-700" },
  NOT_SHARED: { label: "Not set up", tone: "bg-slate-100 text-slate-500" },
};
export const LINE_LABEL: Record<LineKey, string> = { STAYS: "Stays", LONG_STAY: "Long stays", TOURS: "Tours" };
/** The link is live, and nobody opened it in this period. */
export const isQuiet = (row: PartnerRow) => row.collection === "LIVE" && row.collectionOpens === 0;
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
