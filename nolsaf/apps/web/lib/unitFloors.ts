/*
 * The floor a let home is on, as the owner answered it. Saved with the rooms:
 * `floorDistribution` counts homes per floor (0 is the ground floor); `floors`
 * naming more than one floor without counts means one home fills the building.
 */
export type FloorAnswer = { floors: number[]; whole: boolean };

export function floorAnswer(room: { floors?: unknown; floorDistribution?: unknown } | null | undefined, total: number): FloorAnswer {
  let spread: unknown = room?.floorDistribution;
  if (typeof spread === "string") try { spread = JSON.parse(spread); } catch { spread = null; }
  const real = (floor: number) => Number.isInteger(floor) && floor >= 0 && floor < Math.max(1, total);
  const floors = spread && typeof spread === "object" && !Array.isArray(spread)
    ? Object.entries(spread).filter(([floor, count]) => real(Number(floor)) && Number(count) > 0).map(([floor]) => Number(floor)).sort((a, b) => a - b) : [];
  if (floors.length) return { floors, whole: false };
  const listed = Array.isArray(room?.floors) ? [...new Set(room.floors.map(Number))].filter(real).sort((a, b) => a - b) : [];
  return listed.length > 1 ? { floors: listed, whole: true } : { floors: [], whole: false };
}

const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
export const floorTitle = (floor: number) => (floor === 0 ? "Ground floor" : `${nth(floor)} floor`);
/** "2nd floor", "Ground and 1st floors". */
export function floorWords(floors: number[]): string {
  if (floors.length < 2) return floors.length ? floorTitle(floors[0]) : "";
  const names = floors.map((floor) => (floor === 0 ? "Ground" : nth(floor)));
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)} floors`;
}

/** Whether every home of this layout has its floor. */
export function floorsAnswered({ units, count, total, floors, spread }: { units: boolean; count: number; total: number; floors: number[]; spread: Record<number, number> }): boolean {
  if (total < 2) return true;
  if (floors.some((floor) => floor < 0 || floor >= total)) return false;
  const placed = floors.reduce((sum, floor) => sum + (Number(spread[floor]) || 0), 0);
  return units ? count > 0 && placed === count : placed === 1 || floors.length === total;
}
