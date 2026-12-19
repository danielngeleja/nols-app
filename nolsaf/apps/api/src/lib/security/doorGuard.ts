// Marks middleware that guards a door (authentication or a role check), so
// the route manifest test can prove every non-public route sits behind one.
// The mark changes nothing at runtime.

export type DoorGuardInfo = {
  /** Establishes who the caller is (rejects anonymous requests). */
  authenticates: boolean;
  /** Role the caller must have, if this guard checks one. "ANY" = any signed-in user. */
  role: string | null;
};

const MARK = Symbol.for("nolsaf.doorGuard");

export function markDoorGuard<T extends (...args: any[]) => any>(fn: T, info: DoorGuardInfo): T {
  Object.defineProperty(fn, MARK, { value: info, enumerable: false });
  return fn;
}

export function doorGuardOf(fn: unknown): DoorGuardInfo | null {
  if (typeof fn !== "function") return null;
  return ((fn as any)[MARK] as DoorGuardInfo | undefined) ?? null;
}
