/** Kept apart from the list of requests: the regions of Tanzania are a large file only the lead form needs. */
import type { HomeAsk } from "./homeRequest";
import { factOf, needLine } from "./partnerHomes";
import { REGIONS_FULL_DATA } from "./tzRegionsFull";

const plain = (text: string) => text.toLowerCase().replace(/[^a-z]/g, "");
const TYPES: Record<string, string> = { Apartment: "Apartment", House: "House", "Hotel or guest house": "Hotel" };
/** A new owner for this request: the form opens with what is known already. */
export function leadFor(ask: HomeAsk) {
  const near = factOf(ask, "Near"), region = near.split(",").reverse().map((part) => REGIONS_FULL_DATA.find(({ name }) => plain(name) === plain(part))?.name).find(Boolean) ?? "";
  return { region, propertyType: TYPES[factOf(ask, "Kind")] ?? "", proposedProduct: "MARKETPLACE" as const, notes: `For a visitor NoLSAF is finding a home for, near ${near}: ${needLine(ask)}.` };
}
