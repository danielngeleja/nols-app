/** One line of an operator's fleet: so many vehicles with so many passenger seats each. */
export type FleetLine = { count: number; seats: number };

export const fleetSeats = (fleet: FleetLine[]) => fleet.reduce((sum, line) => sum + line.count * line.seats, 0);

/**
 * Seats a group in as few vehicles as possible: the smallest one that takes
 * everybody left, or the biggest one free when none does. The group is then
 * shared out evenly, so nobody rides alone behind a full car. Returns, for each
 * fleet line, how many people sit in each vehicle used. People who do not fit
 * are left out, so callers keep the group within `fleetSeats`.
 */
export function seatGroup(fleet: FleetLine[], people: number): number[][] {
  const used: number[][] = fleet.map(() => []);
  let left = people;
  while (left > 0) {
    let best = -1;
    fleet.forEach((line, n) => {
      if (line.seats <= 0 || used[n].length >= line.count) return;
      if (best < 0) { best = n; return; }
      const fits = line.seats >= left, bestFits = fleet[best].seats >= left;
      if (fits ? !bestFits || line.seats < fleet[best].seats : !bestFits && line.seats > fleet[best].seats) best = n;
    });
    if (best < 0) break;
    const seated = Math.min(left, fleet[best].seats);
    used[best].push(seated);
    left -= seated;
  }
  const cars = used.flatMap((line, n) => line.map((_, k) => ({ n, k })));
  if (cars.length < 2) return used;
  const seated = people - left;
  cars.forEach(({ n, k }) => { used[n][k] = 0; });
  for (let person = 0; person < seated; person += 1) {
    const { n, k } = cars.reduce((a, b) => (used[b.n][b.k] / fleet[b.n].seats < used[a.n][a.k] / fleet[a.n].seats ? b : a));
    used[n][k] += 1;
  }
  return used;
}
