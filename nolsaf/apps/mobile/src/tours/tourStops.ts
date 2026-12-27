/** One place an operator's tours go to, with the cheapest tour there. */
export type TourStop = { name: string; days: number | null; price: number | null; currency: string };

/** "SERENGETI NATIONAL PARK / MARA" reads as "Serengeti". */
export function stopName(destination: string): string {
  const first = destination.split(/\s*(?:\/|,|&|\band\b|\bto\b|->|→)\s*/i).find((part) => part.trim()) ?? "";
  return first.replace(/\b(national park|conservation area|game reserve|marine park|np)\b/gi, "").replace(/(\S)\s+city\s*$/i, "$1").replace(/\s+/g, " ").trim()
    .toLowerCase().replace(/(^|[\s-])\p{L}/gu, (letter) => letter.toUpperCase())
    .replace(/ (Es|Wa|Ya|La) /g, (word) => word.toLowerCase());
}

/** The places on the line, cheapest tour first, each once. Three fit on a phone. */
export function tourStops(tours: Array<{ destination: string; days: number | null; price: number | null; currency: string }>, count = 3): TourStop[] {
  const stops = new Map<string, TourStop>();
  for (const { destination, ...tour } of [...tours].sort((a, b) => (a.price ?? Number.MAX_VALUE) - (b.price ?? Number.MAX_VALUE))) {
    const name = stopName(destination);
    if (name && !stops.has(name)) stops.set(name, { name, ...tour });
  }
  return [...stops.values()].slice(0, count);
}

/** A road that runs `long`, bends down with radius `bend` and runs `down`: where something is after each distance, from its start. */
export function roadTurn(long: number, bend: number, down: number): { full: number; inputRange: number[]; x: number[]; y: number[] } {
  const inputRange = [0], x = [0], y = [0];
  for (let i = 0; i <= 4; i++) {
    const turn = (i / 4) * (Math.PI / 2);
    inputRange.push(long + bend * turn);
    x.push(long + bend * Math.sin(turn));
    y.push(bend * (1 - Math.cos(turn)));
  }
  const full = long + (bend * Math.PI) / 2 + down;
  return { full, inputRange: [...inputRange, full], x: [...x, long + bend], y: [...y, bend + down] };
}

/** What the touched place costs and how long it takes, in one line. */
export function stopWords(stop: TourStop): { days: string; price: string } {
  return {
    days: stop.days ? `${stop.days} ${stop.days === 1 ? "day" : "days"}` : "",
    price: stop.price ? `${stop.currency} ${Math.round(stop.price).toLocaleString("en-US")}` : ""
  };
}
