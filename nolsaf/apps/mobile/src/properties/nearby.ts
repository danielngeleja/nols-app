import type { NearbyFacility } from "./propertyServices";

/** Beyond this nobody is told to walk, even when the owner ticked it. */
const WALK_KM = 5;
/** Beyond this the road is drawn broken: the place is not really near. */
const FAR_KM = 50;

const WAYS: Array<[RegExp, string]> = [[/walk/i, "walk"], [/boda|motor/i, "boda"], [/public|bus|daladala/i, "bus"], [/car|taxi/i, "taxi"]];

export type NearbyStop = {
  name: string;
  /** "Public hospital", when the name alone does not say it. */
  kind: string;
  /** "Walk, boda, bus or taxi". */
  ways: string;
  /** Empty when the owner gave no distance. */
  km: string;
  /** How long the road down to this stop is drawn, in points. */
  road: number;
  far: boolean;
};

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function reachWords(ways: string[] | undefined, km: number | undefined): string {
  const said = WAYS.filter(([way, word]) => (word !== "walk" || (km !== undefined && km <= WALK_KM)) && ways?.some((one) => way.test(one))).map(([, word]) => word);
  const last = said.pop();
  return last ? sentence(said.length ? `${said.join(", ")} or ${last}` : last) : "";
}

/** Places nearest first; those with no distance come last. A longer way is a longer road, within reason. */
export function nearbyStops(places: NearbyFacility[]): NearbyStop[] {
  const known = (place: NearbyFacility) => place.distanceKm && place.distanceKm > 0 ? place.distanceKm : undefined;
  let before = 0;
  return [...places].sort((a, b) => (known(a) ?? Infinity) - (known(b) ?? Infinity)).map((place) => {
    const km = known(place);
    const type = (place.type ?? "").replace(/[_-]+/g, " ").trim().toLowerCase();
    const owner = /public|gov/i.test(place.ownership ?? "") ? "public" : /private/i.test(place.ownership ?? "") ? "private" : "";
    const name = place.name || sentence(type);
    const saysType = !type || name.toLowerCase().includes(type);
    const jump = km === undefined ? 0 : km - before;
    if (km !== undefined) before = km;
    return {
      name,
      kind: owner && type ? sentence(`${owner} ${type}`) : saysType ? "" : sentence(type),
      ways: reachWords(place.reachableBy, km),
      km: km === undefined ? "" : km < 1 ? `${Math.round(km * 1000)} m` : `${Number(km.toFixed(1)).toLocaleString("en-US")} km`,
      road: Math.round(12 + Math.min(18, 6 * Math.log2(1 + jump))),
      far: jump > FAR_KM
    };
  });
}
