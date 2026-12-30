/**
 * What an admin may change about a nightly listing's money, checked before
 * anything is written: NoLSAF's own percent on this property, and the owner's
 * room prices. Nothing here is guessed: a room price is only replaced when it
 * is still the price the admin was looking at.
 */
import { TYPO_CEILING_RATIO, TYPO_FLOOR_RATIO, changePercent } from "./priceGuardrails.js";

export type RoomPriceChange = { roomKey: string; roomType: string | null; before: number | null; after: number; discount: number | null; changePercent: number | null };
type Property = { rentalMode?: string | null; basePrice?: unknown; roomsSpec?: unknown; services?: unknown };
type Refusal = { ok: false; status: number; error: string };
type Plan = { ok: true; data: { basePrice?: number; roomsSpec?: any[]; services?: any }; rooms: RoomPriceChange[]; reason: string | null };

const MAX_PRICE = 100_000_000;
const refuse = (error: string, status = 400): Refusal => ({ ok: false, status, error });
const priceOf = (value: unknown): number | null => {
  const n = value == null || value === "" ? NaN : Number(String(value).replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const roomPrice = (room: any) => priceOf(room?.pricePerNight ?? room?.price);
const roomsOf = (spec: unknown): any[] => {
  if (typeof spec === "string") try { spec = JSON.parse(spec); } catch { return []; }
  return Array.isArray(spec) ? spec : [];
};
const objectOf = (services: unknown): any => {
  if (typeof services === "string") try { services = JSON.parse(services); } catch { return {}; }
  // Older listings saved a plain list of words; they are kept as tags.
  if (Array.isArray(services)) return { tags: services };
  return services && typeof services === "object" ? services : {};
};

/** The "from" price follows the cheapest room when that is what it was before. An own base price is left alone. */
export function followedBasePrice(base: unknown, before: unknown, after: unknown): number | undefined {
  const lowest = (spec: unknown) => { const prices = roomsOf(spec).map(roomPrice).filter((n): n is number => n != null); return prices.length ? Math.min(...prices) : null; };
  const was = lowest(before), now = lowest(after), saved = priceOf(base);
  return was != null && now != null && saved === was && now !== was ? now : undefined;
}

export function planAdminPricing(property: Property, body: any): Refusal | Plan {
  const plan: Plan = { ok: true, data: {}, rooms: [], reason: String(body?.priceReason ?? "").trim().slice(0, 300) || null };
  const { basePrice, commissionPercent, roomPrices } = body ?? {};

  // An empty base price means "not touched": it must never be saved as zero.
  if (basePrice != null && basePrice !== "" && Number(basePrice) !== Number(property.basePrice ?? 0)) {
    const price = priceOf(basePrice);
    if (price == null || price > MAX_PRICE) return refuse("The base price must be above zero.");
    plan.data.basePrice = price;
  }

  const monthly = property.rentalMode === "LONG_STAY";
  if (monthly && (commissionPercent !== undefined || roomPrices !== undefined)) {
    return refuse("This home is let by the month. Its owner sets the rent, and the monthly rates are the same for every home.", 409);
  }

  if (commissionPercent !== undefined) {
    const services = { ...objectOf(property.services) };
    if (commissionPercent === null) delete services.commissionPercent;
    else {
      if (typeof commissionPercent !== "number" || !Number.isFinite(commissionPercent) || commissionPercent < 0 || commissionPercent > 100) return refuse("The commission must be between 0 and 100%.");
      services.commissionPercent = commissionPercent;
    }
    plan.data.services = services;
  }

  if (roomPrices !== undefined) {
    const rooms = roomsOf(property.roomsSpec);
    if (!Array.isArray(roomPrices) || roomPrices.length > rooms.length) return refuse("The room prices could not be read.");
    const next = [...rooms], seen = new Set<number>();
    for (const line of roomPrices) {
      const index = Number(line?.index), after = priceOf(line?.price), room = rooms[index];
      if (!Number.isInteger(index) || !room || seen.has(index)) return refuse("The room prices could not be read.");
      seen.add(index);
      const name = String(room.roomType || room.name || `Room ${index + 1}`), before = roomPrice(room);
      if (after == null || after > MAX_PRICE) return refuse(`Enter a price above zero for ${name}.`);
      if (before !== priceOf(line.was) || (line.roomType != null && String(line.roomType) !== String(room.roomType ?? ""))) return refuse("The owner changed these rooms while you had them open. Open Pricing again to see the new prices.", 409);
      if (after === before) continue;
      if (before != null && (after < before * TYPO_FLOOR_RATIO || after > before * TYPO_CEILING_RATIO)) return refuse(`The new price for ${name} looks like a typing mistake. Check the zeros.`);
      next[index] = { ...room, pricePerNight: after, price: after };
      plan.rooms.push({
        roomKey: String(room.code || room.roomCode || room.roomType || `room-${index}`).slice(0, 120), roomType: room.roomType ? String(room.roomType).slice(0, 160) : null,
        before, after, discount: Number(room.discountPercent) > 0 ? Number(room.discountPercent) : null, changePercent: changePercent(before, after),
      });
    }
    if (plan.rooms.length) {
      if ((plan.reason?.length ?? 0) < 5) return refuse("Say why you are changing the owner's price.");
      plan.data.roomsSpec = next;
      if (plan.data.basePrice === undefined) {
        const followed = followedBasePrice(property.basePrice, rooms, next);
        if (followed !== undefined) plan.data.basePrice = followed;
      }
    }
  }
  return plan;
}
