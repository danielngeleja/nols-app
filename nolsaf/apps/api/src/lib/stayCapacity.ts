// Half-open ranges. Count simultaneous demand, keeping named units
// unavailable across the complete stay even when dates differ.
export type StayUse = { start: string; end: string; weight: number; lease: boolean; unit?: string; block?: boolean };
/** The hotel day in Tanzania. Holds saved from a phone or laptop here start at midnight EAT, which is still the day before in UTC. */
export const eatDay = (value: Date | string) => new Date(new Date(value).getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
export function roomCount(entry: any): number {
  const n = Math.trunc(Number(entry?.rooms ?? entry?.roomsCount ?? entry?.count ?? 1));
  return Number.isFinite(n) && n > 0 ? n : 1;
}
export function assignedUnit(code: unknown, bucket: string) {
  const value = String(code ?? "").trim().toLowerCase();
  return value !== bucket.toLowerCase() && /-\d+$/.test(value) ? value : undefined;
}
export function peakUse(rows: StayUse[], from: string, to: string) {
  const events = new Map<string, number[]>();
  const units = new Set<string>();
  for (const row of rows) {
    if (row.end <= from || row.start >= to || row.end <= row.start) continue;
    if (row.unit) units.add(row.unit);
    for (const sign of [1, -1]) {
      const day = sign === 1 ? (row.start < from ? from : row.start) : row.end;
      const delta = events.get(day) ?? [0, 0, 0];
      delta[row.block ? 1 : 0] += sign * row.weight;
      if (row.lease) delta[2] += sign;
      events.set(day, delta);
    }
  }
  let booked = 0, blocked = 0, leases = 0;
  const peak = { used: 0, booked: 0, blocked: 0, day: from, leases: 0 };
  for (const day of [...events.keys()].sort()) {
    const change = events.get(day)!;
    booked += change[0]; blocked += change[1]; leases += change[2];
    if (booked + blocked > peak.used) Object.assign(peak, { used: booked + blocked, booked, blocked, day });
    peak.leases = Math.max(peak.leases, leases);
  }
  peak.blocked += Math.max(0, units.size - peak.used);
  peak.used = Math.max(peak.used, units.size);
  return peak;
}

type Capacity = { totalBeds: number; totalRooms: number; bookedRooms: number; bookedBeds: number;
  blockedRooms: number; blockedBeds: number; availableRooms: number; availableBeds: number };
export function applyStayCapacity(buckets: Record<string, Capacity>, bookings: any[], blocks: any[],
  from: Date, to: Date, resolve: (code: string) => string[]) {
  const day = eatDay;
  const byType = new Map(Object.keys(buckets).map(key => [key, [] as StayUse[]]));
  function add(row: any, block: boolean) {
    // NRMS unit identifiers can be arbitrary (e.g. "101"). Its type identifies the pool.
    const pool = row.roomTypeName || row.roomCode;
    const targets = pool ? resolve(pool) : [...byType.keys()];
    for (const key of targets) byType.get(key)?.push({
      start: day((block ? row.startDate : row.checkIn) ?? from),
      end: day((block ? row.endDate : row.checkOut) ?? to),
      weight: block && row.source === "LONG_STAY" && !row.roomCode
        ? buckets[key].totalRooms : Math.max(1, Number(block ? row.bedsBlocked : row.roomsQty) || 1),
      lease: row.source === "LONG_STAY", block, unit: row.roomUnitCode?.trim().toLowerCase() || assignedUnit(row.roomCode, key),
    });
  }
  bookings.forEach(row => add(row, false));
  blocks.forEach(row => add(row, true));
  for (const [key, rows] of byType) {
    const v = buckets[key];
    const peak = peakUse(rows, day(from), day(to));
    const beds = Math.max(1, Math.round(v.totalBeds / Math.max(1, v.totalRooms)));
    v.bookedRooms = peak.booked; v.blockedRooms = peak.blocked;
    v.bookedBeds = peak.booked * beds; v.blockedBeds = peak.blocked * beds;
    v.availableRooms = Math.max(0, v.totalRooms - peak.used);
    v.availableBeds = v.availableRooms ? Math.max(0, v.totalBeds - peak.used * beds) : 0;
  }
}
