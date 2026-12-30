/**
 * How a building is put together from what the owner saved: which homes stand
 * on which floor, and what was left unsaid. Nothing is guessed: a home whose
 * floors were not given is reported, not spread over the building.
 * Floor 0 is the ground floor.
 */
export type HomePlace = { name: string; whole: boolean; units: number; floors: Array<{ floor: number; count: number }>; unplaced: number };
export type FloorRow =
  | { kind: "floor"; floor: number; homes: Array<{ name: string; whole: boolean; count: number }>; uses: string[] }
  | { kind: "empty"; from: number; to: number };

function floorsOf(value: unknown): Array<{ floor: number; count: number }> {
  let map: unknown = value;
  if (typeof map === "string") try { map = JSON.parse(map); } catch { map = null; }
  if (!map || typeof map !== "object" || Array.isArray(map)) return [];
  return Object.entries(map).map(([floor, count]) => ({ floor: Number(floor), count: Number(count) }))
    .filter(({ floor, count }) => Number.isInteger(floor) && floor >= 0 && floor <= 200 && Number.isFinite(count) && count > 0)
    .sort((a, b) => a.floor - b.floor);
}

/** One home that fills the building names its floors without counting homes on them. */
function placesOf(room: any) {
  const counted = floorsOf(room?.floorDistribution);
  if (counted.length || room?.bookingMode !== "ENTIRE_UNIT" || !Array.isArray(room?.floors) || room.floors.length < 2) return counted;
  return floorsOf(Object.fromEntries(room.floors.map((floor: unknown) => [Number(floor), 1])));
}

export function buildingOf(input: { type: string; totalFloors: number | null; rooms: any[]; floorUses: Record<number, string[]> }) {
  const flat = input.type.startsWith("single_stor"), apart = input.type === "separate_units";
  const homes: HomePlace[] = input.rooms.map((room) => {
    const units = Math.max(0, Number(room?.roomsCount ?? room?.count ?? room?.quantity) || 0) || 1;
    const floors = flat ? [{ floor: 0, count: units }] : apart ? [] : placesOf(room);
    return {
      name: String(room?.roomType || room?.name || room?.label || "Room"), whole: room?.bookingMode === "ENTIRE_UNIT", units, floors,
      unplaced: apart ? 0 : Math.max(0, units - floors.reduce((sum, { count }) => sum + count, 0)),
    };
  });
  const usesOf = (floor: number) => input.floorUses[floor] ?? [];
  const highest = Math.max(0, ...homes.flatMap((home) => home.floors.map(({ floor }) => floor)), ...Object.keys(input.floorUses).map(Number));
  const total = flat ? 1 : Math.max(highest + 1, Math.min(201, Number(input.totalFloors) || 0));

  const rows: FloorRow[] = [];
  if (!apart) for (let floor = total - 1; floor >= 0; floor--) {
    const here = homes.flatMap((home) => home.floors.filter((at) => at.floor === floor).map(({ count }) => ({ name: home.name, whole: home.whole, count })));
    const last = rows[rows.length - 1];
    if (here.length || usesOf(floor).length) rows.push({ kind: "floor", floor, homes: here, uses: usesOf(floor) });
    else if (last?.kind === "empty") last.from = floor;
    else rows.push({ kind: "empty", from: floor, to: floor });
  }
  return { apart, total, homes, rows, units: homes.reduce((sum, home) => sum + home.units, 0) };
}
