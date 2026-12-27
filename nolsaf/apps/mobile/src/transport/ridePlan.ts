import { calculateDistanceKm, type GeoPoint, type TransportVehicleType } from "./fare";
import { type PickupCategory, type PickupPoint, type RankedPickupPoint, rankNearest } from "./tanzaniaLocations";

/** NoLSAF prices no ride longer than this. The web booking page has the same limit. */
export const MAX_RIDE_KM = 150;

/** The stops of the ride slide, from left to right. */
export const RIDE_STOPS: Array<{ type: TransportVehicleType | null; name: string; room: string }> = [
  { type: null, name: "No ride", room: "" },
  { type: "BODA", name: "Boda", room: "1 seat" },
  { type: "BAJAJI", name: "Bajaji", room: "Up to 3 people" },
  { type: "CAR", name: "Car", room: "Up to 4 people" },
  { type: "XL", name: "XL", room: "Up to 6 people" },
  { type: "PREMIUM", name: "VIP", room: "Premium car" }
];

/** The stop under a point `x` of a slide `width` wide. */
export function stopAt(x: number, width: number): number {
  if (width <= 0) return 0;
  return Math.min(RIDE_STOPS.length - 1, Math.max(0, Math.floor((x / width) * RIDE_STOPS.length)));
}

const EAT_MS = 3 * 60 * 60 * 1000;
const HALF_HOUR = 30 * 60 * 1000;

/** The day it is in Tanzania, whatever the phone is set to. */
export function eatDay(now = Date.now()): string {
  return new Date(now + EAT_MS).toISOString().slice(0, 10);
}

/** A day and time in Tanzania as one moment, or null when either is missing. */
export function eatMoment(day: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const at = new Date(`${day}T${time}:00+03:00`);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** The days to touch: from check-in on, never a day gone, with a day chosen further away first. */
export function arrivalDays(checkIn: string, chosen: string, today: string, count = 5): string[] {
  const from = checkIn > today ? checkIn : today;
  const start = Date.parse(`${from}T00:00:00Z`);
  const days = Array.from({ length: count }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
  return chosen && !days.includes(chosen) ? [chosen, ...days].sort() : days;
}

/** Every half hour of a day. Today starts half an hour from now, so a driver can still get there. */
export function arrivalTimes(day: string, now = Date.now()): string[] {
  return Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`)
    .filter((time) => (eatMoment(day, time)?.getTime() ?? 0) >= now + HALF_HOUR);
}

/** Where the time strip opens: the chosen time, or the middle of the day. */
export function openTimeAt(times: string[], chosen: string): number {
  const at = times.indexOf(chosen);
  return at >= 0 ? at : Math.max(0, times.findIndex((time) => time >= "10:00"));
}

export const ARRIVAL_WAYS: Array<{ category: PickupCategory; name: string; ask: string; number: string }> = [
  { category: "airport", name: "Flight", ask: "When do you land?", number: "Flight number" },
  { category: "bus_terminal", name: "Bus", ask: "When does your bus arrive?", number: "Bus name or number" },
  { category: "train_station", name: "Train", ask: "When does your train arrive?", number: "Train number" },
  { category: "ferry_port", name: "Ferry", ask: "When does your ferry arrive?", number: "Ferry name" }
];

/** Where a ride starts: a place of arrival, or where the guest is now. */
export type RideStart = PickupCategory | "here";

export const arrivalWay = (category: PickupCategory) => ARRIVAL_WAYS.find((way) => way.category === category) ?? ARRIVAL_WAYS[0];

/** The islands, so no car is offered across the sea: Unguja, Pemba and Mafia, as south, north, west, east. */
const ISLANDS = [[-6.55, -5.7, 39.15, 39.65], [-5.5, -4.8, 39.55, 39.95], [-8.05, -7.6, 39.55, 39.95]];
const island = ({ latitude, longitude }: GeoPoint) =>
  ISLANDS.findIndex(([south, north, west, east]) => latitude >= south && latitude <= north && longitude >= west && longitude <= east);

/** The places a ride to this stay can start from, nearest first. A stay without a spot on the map gets them all. */
export function placesInReach(points: PickupPoint[], stay: GeoPoint | null): RankedPickupPoint[] {
  const ranked = rankNearest(points, stay, points.length);
  return stay ? ranked.filter((point) => !outOfReach({ latitude: point.lat, longitude: point.lng }, stay)) : ranked;
}

export function outOfReach(origin: GeoPoint | null, stay: GeoPoint | null): boolean {
  return Boolean(origin && stay && (island(origin) !== island(stay) || calculateDistanceKm(origin, stay) > MAX_RIDE_KM));
}

/** Ready answers to "Where should the driver wait?". Terminals are named only where we are sure of them. */
export function meetSpots(point: Pick<PickupPoint, "category" | "iataCode">): string[] {
  if (point.iataCode === "DAR") return ["Terminal 3 exit", "Terminal 2 exit"];
  if (point.category === "airport") return ["Arrivals exit", "Main entrance"];
  if (point.category === "ferry_port") return ["Passenger exit", "Main gate"];
  if (point.category === "train_station") return ["Main entrance", "Ticket office"];
  return ["Main gate", "Ticket office"];
}
