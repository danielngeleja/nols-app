import type { RoomSpec } from "./types";
import { roomsPerFloor } from "./roomSpec";
import type { StayBookingStyle } from "./stayPresentation";

export type Kind = { name: string; count: number };
/** One sheet of the drawing: a floor, or a few neighbours when the building is tall. */
export type FloorSheet = { floors: number[]; kinds: Kind[]; total: number };
export type Building = {
  title: string;
  detail: string;
  /** From the ground up. An empty floor list means the owner did not say which floor. */
  sheets: FloorSheet[];
  /** Every kind in one order, so each keeps its colour on every floor. */
  names: string[];
  /** Every room is known to be on the ground. */
  ground: boolean;
};

const MOST = 5;
const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const level = (floor: number) => floor === 0 ? "Ground" : floor < 0 ? "Basement" : String(floor);

/** The short name under the drawing: "Ground", "2", "3, 4", "10 to 14". */
export function sheetTab({ floors }: FloorSheet): string {
  if (!floors.length) return "";
  const first = level(floors[0]), last = level(floors[floors.length - 1]);
  return floors.length === 1 ? first : floors.length === 2 ? `${first}, ${last}` : `${first} to ${last}`;
}

/** "7 rooms on floor 1", or only "9 rooms" when no floor was given. */
export function sheetWords(sheet: FloorSheet, thing: string): string {
  const rooms = many(sheet.total, thing);
  if (!sheet.floors.length) return rooms;
  if (sheet.floors.length > 1) return `${rooms} on floors ${sheetTab(sheet).replace(", ", " and ").toLowerCase()}`;
  const [floor] = sheet.floors;
  return `${rooms} ${floor === 0 ? "on the ground floor" : floor < 0 ? "in the basement" : `on floor ${floor}`}`;
}

function join(a: FloorSheet, b: FloorSheet): FloorSheet {
  const kinds = a.kinds.map((kind) => ({ ...kind }));
  for (const kind of b.kinds) {
    const same = kinds.find(({ name }) => name === kind.name);
    if (same) same.count += kind.count;
    else kinds.push({ ...kind });
  }
  return { floors: [...a.floors, ...b.floors], kinds, total: a.total + b.total };
}

/** Never more than five sheets: the emptiest neighbours share one. The ground floor stays alone. */
function squeeze(sheets: FloorSheet[]): FloorSheet[] {
  const out = [...sheets];
  while (out.length > MOST) {
    let at = -1;
    for (let i = 0; i < out.length - 1; i++) {
      if (out[i].floors.some((floor) => floor <= 0)) continue;
      if (at < 0 || out[i].total + out[i + 1].total < out[at].total + out[at + 1].total) at = i;
    }
    if (at < 0) break;
    out.splice(at, 2, join(out[at], out[at + 1]));
  }
  return out;
}

/** What the owner told about the building, ready to draw. Null when there is nothing to count. */
export function building(stay: {
  style: StayBookingStyle;
  rooms: RoomSpec[];
  buildingType?: string | null;
  totalFloors?: number | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
}): Building | null {
  const thing = stay.style === "ENTIRE" ? "bedroom" : stay.style === "UNITS" ? "unit" : "room";
  const perFloor = new Map<number, FloorSheet>();
  let whole: FloorSheet = { floors: [], kinds: [], total: 0 };
  if (stay.style === "ENTIRE") {
    const total = Number(stay.bedrooms) || 0;
    whole = { floors: [], kinds: [{ name: "Bedroom", count: total }], total };
  } else stay.rooms.forEach((room, i) => {
    const name = String(room.roomType || room.name || `Room ${i + 1}`).trim();
    const floors = [...roomsPerFloor(room)];
    const placed = floors.reduce((sum, [, count]) => sum + count, 0);
    const count = Math.max(Number(room.roomsCount ?? room.count ?? room.quantity) || 0, placed);
    if (!count) return;
    whole = join(whole, { floors: [], kinds: [{ name, count }], total: count });
    for (const [floor, here] of floors) {
      const sheet: FloorSheet = { floors: [], kinds: [{ name, count: here }], total: here };
      const before = perFloor.get(floor);
      perFloor.set(floor, { ...(before ? join(before, sheet) : sheet), floors: [floor] });
    }
  });
  if (!whole.total) return null;

  const known = [...perFloor.values()].sort((a, b) => a.floors[0] - b.floors[0]);
  const placed = known.reduce((sum, sheet) => sum + sheet.total, 0);
  // A building of one storey has only the ground, even when nobody said so room by room.
  const flat = !known.length && /^single[_\s-]?stor/i.test(String(stay.buildingType ?? "")) && Number(stay.totalFloors || 1) === 1;
  const sheets = known.length ? squeeze(known) : [{ ...whole, floors: flat ? [0] : [] }];
  const ground = sheets.length === 1 && sheets[0].floors.length === 1 && sheets[0].floors[0] === 0 && (flat || placed === whole.total);
  const all = many(whole.total, thing);
  const storeys = Number(stay.totalFloors) || 0;

  return {
    title: ground ? `${all}${whole.total > 1 ? ", all" : ""} on the ground floor` : known.length > 1 ? `${all} on ${known.length} floors` : known.length && placed === whole.total ? sheetWords(known[0], thing) : all,
    detail: [
      storeys > Math.max(1, known.length) ? `${storeys} floors in the building` : "",
      stay.bathrooms ? many(stay.bathrooms, "bathroom") : "",
      known.length && placed < whole.total ? `${many(whole.total - placed, thing)} with no floor given` : ""
    ].filter(Boolean).join(", "),
    sheets,
    names: whole.kinds.map(({ name }) => name),
    ground
  };
}
