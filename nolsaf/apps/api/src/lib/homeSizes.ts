/**
 * What a listing lets, counted in bedrooms. An apartment is chosen by its size,
 * and one address can sell several: a 2-bedroom unit and a 3-bedroom unit, each
 * at its own price. Property.totalBedrooms adds them all up, so it cannot answer
 * "which places have a 2-bedroom?"; the units in roomsSpec can.
 */
import { discountedNightlyNet, roomDiscountPercent } from "./roomDiscount.js";

/** A private room inside the place, not a home of its own. */
export const PRIVATE_ROOM = 0;
/** Sizes from here up are searched together, as "4 or more". */
export const LARGEST_SIZE = 4;

export type HomeUnit = { bedrooms: number; price: number | null; code: string | null };

const positive = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : null; };

function entries(spec: unknown): any[] {
  let value: any = spec;
  if (typeof value === "string") { try { value = JSON.parse(value); } catch { return []; } }
  const rooms = Array.isArray(value) ? value : Array.isArray(value?.rooms) ? value.rooms : [];
  return rooms.filter((room: unknown) => room && typeof room === "object");
}

/** Bedrooms in one saved room type; null when the owner never said. */
export function bedroomsOf(room: any, only: boolean, totalBedrooms: unknown): number | null {
  if (room?.bookingMode !== "ENTIRE_UNIT") return PRIVATE_ROOM;
  const listed = Array.isArray(room.bedrooms) ? room.bedrooms.length : positive(room.bedrooms);
  return listed || (only && room.unitStyle !== "UNIT" ? positive(totalBedrooms) : null);
}

/** Every size this listing lets, with what the owner earns a night for it. */
export function homeUnits(p: { roomsSpec?: unknown; totalBedrooms?: unknown; basePrice?: unknown; rentalMode?: unknown }): HomeUnit[] {
  const rooms = entries(p.roomsSpec);
  if (!rooms.length) {
    const bedrooms = p.rentalMode === "LONG_STAY" ? positive(p.totalBedrooms) : null;
    return bedrooms ? [{ bedrooms, price: null, code: null }] : [];
  }
  return rooms.flatMap((room) => {
    const bedrooms = bedroomsOf(room, rooms.length === 1, p.totalBedrooms);
    if (bedrooms == null) return [];
    const own = positive(room.pricePerNight ?? room.price);
    return [{ bedrooms, price: own ? discountedNightlyNet(own, roomDiscountPercent(room)) : positive(p.basePrice), code: room.code ?? room.roomCode ?? null }];
  });
}

export const homeSizes = (p: Parameters<typeof homeUnits>[0]) => [...new Set(homeUnits(p).map((unit) => unit.bedrooms))].sort((a, b) => a - b);

/** "0" is a private room, "1" to "3" are exact, "4" is four or more. */
export function parseSize(value: unknown): number | undefined {
  const text = String(value ?? "").trim();
  return /^[0-4]$/.test(text) ? Number(text) : undefined;
}

export const sizeBucket = (bedrooms: number) => Math.min(bedrooms, LARGEST_SIZE);
