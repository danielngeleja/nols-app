type Offer = { room: { code: string } | null };
type Unit = {
  roomCode?: string;
  pricePerNight: number | null;
  hasOwnNightlyRate: boolean;
  bookingMode: string;
  unitStyle: string | null;
  roomsCount: number | null;
};

// Never use a label, a stripped suffix or the property's "from" price as proof of a match.
export function exactMonthlyCode(options: Offer[], code: string | null) {
  if (!code?.trim() || code === "default") return null;
  return options.filter(o => o.room?.code === code).length === 1 ? code : null;
}

// Carry a monthly choice into booking only when availability confirms that exact code.
export function availableNightlyChoice(code: string, available: boolean, rooms: { code: string; free: number }[]) {
  return available && code !== "default" && code.trim() && rooms.some(r => r.code === code && r.free > 0)
    ? code : null;
}

export function comparisonRate(
  units: Unit[], monthly: (Offer & { wholePlace: boolean; options?: Offer[] }) | null,
  selectedNight: string | null, currency: string | null | undefined,
) {
  if (!monthly || currency !== "TZS") return null;
  let unit: Unit | undefined;
  if (monthly.wholePlace) {
    if (monthly.room || units.length !== 1) return null;
    unit = units[0];
    if (!unit || unit.bookingMode !== "ENTIRE_UNIT" || unit.unitStyle === "UNIT" || unit.roomsCount !== 1) return null;
    if (selectedNight && selectedNight !== unit.roomCode) return null;
  } else {
    const code = exactMonthlyCode(monthly.options ?? [monthly], monthly.room?.code ?? null);
    if (!code || (selectedNight && selectedNight !== code)) return null;
    const matches = units.filter(row => row.roomCode === code);
    if (matches.length !== 1) return null;
    unit = matches[0];
  }
  const rate = unit?.pricePerNight;
  return unit?.hasOwnNightlyRate && rate != null && Number.isFinite(rate) && rate > 0 ? rate : null;
}
