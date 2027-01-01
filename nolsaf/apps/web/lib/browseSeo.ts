import { REGIONS } from "./tzRegions";

const FURNISHINGS: Record<string, string> = { FURNISHED: "Furnished", SEMI: "Semi-furnished", UNFURNISHED: "Unfurnished" };

/*
 * What Google and the browser tab call each view of the browse page.
 *
 * Stays, homes by the month and event venues share one path, so each view (and
 * each region and kind of stay inside it) gets the words people search for and
 * one address of its own. Every other filter points back to that address.
 *
 * Every title reads "NoLSAF | what the page is".
 */

type Params = Record<string, string | string[] | undefined>;
type Kind = "stays" | "monthly" | "events";

export type BrowseSeo = {
  /** Whole, with the brand already in it. */
  title: string;
  description: string;
  /** The main heading on the page. */
  heading: string;
  /** The one address for this view. */
  path: string;
  /** Where the API lists the same view. */
  api: string;
  /** A search in the visitor's own words is not a page to list in Google. */
  search: boolean;
};

const TYPES: Record<string, string> = {
  HOTEL: "Hotels", LODGE: "Lodges", APARTMENT: "Apartments", VILLA: "Villas", GUEST_HOUSE: "Guest Houses", BUNGALOW: "Bungalows",
  CONDO: "Condos", CABIN: "Cabins", HOMESTAY: "Homestays", TOWNHOUSE: "Townhouses", HOUSE: "Houses", HOSTEL: "Hostels",
};

const keyOf = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
/** "DAR-ES-SALAAM" reads "Dar es Salaam". */
const nameOf = (value: string) => value.toLowerCase().split(/[\s-]+/).map((word) => (word === "es" ? word : word.charAt(0).toUpperCase() + word.slice(1))).join(" ");
const REGION_NAMES = new Map([...REGIONS.map((region) => region.name), "ZANZIBAR"].map((name) => [keyOf(name), nameOf(name)]));

/** A region we know, however it was written; null for anything else. */
export const regionName = (value: string | null | undefined) => (value ? REGION_NAMES.get(keyOf(value)) ?? null : null);

export function browsePath({ kind = "stays", region = null, type = null, furnishing = null }: { kind?: Kind; region?: string | null; type?: string | null; furnishing?: string | null }): string {
  const params = new URLSearchParams();
  if (kind === "monthly") params.set("rental", "long-stay");
  if (kind === "events") params.set("rental", "events");
  if (region && kind !== "events") params.set("region", keyOf(region));
  if (type) params.set("types", type);
  if (furnishing && kind === "monthly") params.set("furnishing", furnishing);
  const query = params.toString();
  return `/public/properties${query ? `?${query}` : ""}`;
}

/** `total` is how many the view holds, when known: a real number says more than an adjective. */
export function browseSeo(params: Params, total = 0): BrowseSeo {
  const one = (key: string) => { const value = params[key]; return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""; };
  const kind: Kind = one("rental") === "long-stay" ? "monthly" : one("rental") === "events" ? "events" : "stays";
  const q = one("q");
  const region = regionName(one(kind === "events" ? "eventRegion" : "region"));
  const picked = (one("types") || one("type")).split(",").filter(Boolean);
  const type = kind !== "events" && picked.length === 1 && TYPES[picked[0].toUpperCase()] ? picked[0].toUpperCase() : null;
  const at = region ?? "Tanzania";
  const label = type ? TYPES[type] : null;
  const many = (noun: string) => (total >= 5 ? `Choose from ${total} ${noun} in ${at}.` : `Find ${noun} in ${at}.`);
  const furnishing = kind === "monthly" && FURNISHINGS[one("furnishing")] ? one("furnishing") : null;
  const path = browsePath({ kind, region, type, furnishing });
  const list = new URLSearchParams({ page: "1", pageSize: "20", ...(kind === "monthly" ? { rental: "long-stay" } : {}), ...(region ? { region: keyOf(region) } : {}), ...(type ? { types: type } : {}), ...(furnishing ? { furnishing } : {}) });
  const base = { path, api: kind === "events" ? "/api/public/properties/event-venues" : `/api/public/properties?${list}`, search: Boolean(q) };

  const homes = furnishing ? `${FURNISHINGS[furnishing]} ${(label ?? "Homes").toLowerCase()}` : label ?? "Homes";
  if (kind === "monthly") return {
    ...base,
    title: `NoLSAF | ${furnishing ? `${FURNISHINGS[furnishing]} ${label ?? "Homes"}` : homes} for Rent by the Month${region ? `, ${region}` : ""}`,
    description: `${many(`${homes.toLowerCase()} to rent`)} No broker fee, and we hold your first month until you move in. Nyumba za kupanga kwa mwezi.`,
    heading: `${homes} to rent by the month${region ? ` in ${region}` : ""}`,
  };
  if (kind === "events") return {
    ...base,
    title: `NoLSAF | Wedding & Event Venues in ${at}`,
    description: `Find gardens, halls and rooftops in ${at} for your wedding, send-off, party or meeting. We hold your deposit, not the owner. Kumbi za harusi na sherehe.`,
    heading: `Event venues${region ? ` in ${region}` : ""}`,
  };
  return {
    ...base,
    title: `NoLSAF | ${label ?? "Places to Stay"} in ${at}`,
    description: `${many(label ? label.toLowerCase() : "places to stay")} We hold your payment until you check in. Pay by M-Pesa, Airtel Money, card or bank.`,
    heading: label || region ? `${label ?? "Places to stay"} in ${at}` : "Find your stay",
  };
}
