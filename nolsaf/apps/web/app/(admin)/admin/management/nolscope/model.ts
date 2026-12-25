import { Activity, BadgeCheck, Landmark, MapPin, Mountain, Route, SunSnow, TreePine, type LucideIcon } from "lucide-react";
import { countryName } from "@/lib/isoCountries";

export type Counted = { key: string; count: number };
export type Recent = {
  reference: string; at: string; country: string; from: "web" | "app" | null; account: boolean; stops: Array<{ name: string; days: number | null }>; start: string;
  people: number; children: number; tier: string; transport: string | null; total: number; opened: number; booked: boolean;
};
export type Usage = {
  checkedAt: string; days: number; capped: boolean;
  steps: { estimates: number; earlier: number | null; people: number; countries: number; opened: number; account: number; booked: number; trip: number | null };
  line: Array<{ day: string; days: number; count: number }>;
  countries: Array<{ code: string; count: number; people: number; trip: number | null; booked: number; top: string | null }>;
  places: Array<{ code: string; name: string | null; count: number; nights: number | null }>;
  roads: Array<{ country: string; place: string; count: number }>;
  homes: Counted[]; seenFrom: Counted[]; from: { web: number; app: number };
  months: number[]; parties: Counted[]; tiers: Counted[]; ahead: Counted[]; activities: Array<{ name: string; count: number }>;
  needs: { fares: Array<{ from: string; to: string; count: number }>; visas: Array<{ code: string; count: number }>; old: Partial<Record<TableKey, number>> };
  found: number; page: number; recent: Recent[];
};
export type EstimateParts = { total: number; min: number; max: number; parts: Record<string, number>; activities: string[]; legs: Array<{ from: string; to: string; type: string | null }> };

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const PERIODS = [[30, "30 days"], [90, "90 days"], [365, "12 months"], [0, "All time"]] as const;
export const WORDS: Record<string, string> = {
  TZ: "Tanzania", EA: "East Africa", ABROAD: "Rest of the world", XX: "Not on the list",
  alone: "Alone", two: "Two people", few: "3 to 5 people", family: "With children", group: "6 or more", budget: "Budget", standard: "Standard", luxury: "Luxury",
  month: "Within a month", quarter: "1 to 3 months", half: "3 to 6 months", later: "Later",
  accommodation: "Stays", parkFees: "Park fees", transport: "Transport", activities: "Activities", visa: "Visa", tips: "Tips", travelInsurance: "Insurance", governmentCharges: "Government charges", serviceCharge: "Planning fee (old)",
};

export const usd = (value: number | null | undefined) => (value == null ? "None" : `$${Math.round(value).toLocaleString("en-US")}`);
export const count = (value: number) => value.toLocaleString("en-GB");
export const many = (value: number, one: string, more = `${one}s`) => `${count(value)} ${value === 1 ? one : more}`;
export const country = (code: string) => (code === "XX" ? "Other passport" : countryName(code));
export const said = (value: unknown) => { const text = String(value ?? "").replace(/[-_]+/g, " ").trim(); return text.charAt(0).toUpperCase() + text.slice(1); };
const eat = (options: Intl.DateTimeFormatOptions) => (value: string | Date) => new Date(value).toLocaleString("en-GB", { timeZone: "Africa/Dar_es_Salaam", ...options });
export const day = eat({ day: "numeric", month: "short", year: "numeric" });
export const dayTime = eat({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** What went wrong, in the API's own words when it has any. */
export function whyNot(error: unknown): string {
  const data = (error as { response?: { data?: { error?: string; details?: Array<{ path?: Array<string | number>; message?: string }> } } })?.response?.data, first = data?.details?.[0];
  if (first?.message) return `${said(String(first.path?.[0] ?? "").replace(/([A-Z])/g, " $1").toLowerCase())}: ${first.message}`;
  return data?.error ?? "Not saved. Check the connection and try again.";
}

/* ---------- The rates NoLScope prices with ---------- */

export type Row = Record<string, any> & { id: number };
type Kind = "text" | "long" | "number" | "money" | "pick" | "month" | "months" | "yes" | "country";
export type Field = { key: string; label: string; kind?: Kind; options?: string[]; /** Must be filled. */ must?: boolean; /** Only when adding: a record is known by it afterwards. */ fresh?: boolean };
export type TableKey = "places" | "visas" | "parks" | "charges" | "fares" | "activities" | "rules" | "sites";
export type Table = {
  key: TableKey; label: string; one: string; Icon: LucideIcon; path: string; list: string; entity: string; add?: boolean; remove?: boolean;
  /** When this rate was last checked. */ checked: string;
  name: (row: Row) => string; under: (row: Row) => string; facts: Array<[string, (row: Row) => string]>; fields: Field[];
};

const money = (value: unknown) => (value == null || value === "" ? "None" : usd(Number(value)));
const times = (value: unknown) => `x ${Number(value ?? 1)}`;
const range = (row: Row) => `${money(row.minCost)} to ${money(row.maxCost)}`;
const three: Field[] = [{ key: "minCost", label: "Lowest", kind: "money" }, { key: "averageCost", label: "Usual", kind: "money", must: true }, { key: "maxCost", label: "Highest", kind: "money" }];
const seasons: Field[] = [{ key: "peakMultiplier", label: "Busy months, times", kind: "number" }, { key: "offPeakMultiplier", label: "Quiet months, times", kind: "number" }];
const about: Field = { key: "description", label: "Note", kind: "long" };
const PLACE_TYPES = ["park", "national-park", "conservation-area", "marine-park", "game-reserve", "island", "city", "region", "mountain", "beach"];

export const TABLES: Table[] = [
  {
    key: "places", label: "Destinations", one: "destination", Icon: MapPin, path: "destinations", list: "destinations", entity: "NOLSCOPE_DESTINATION", add: true, checked: "updatedAt",
    name: (row) => row.destinationName, under: (row) => `${said(row.destinationType)}, ${row.region}`, facts: [["Stay prices", (row) => times(row.accommodationMultiplier)], ["Usual stay", (row) => (row.avgStayDays ? many(row.avgStayDays, "night") : "Not set")]],
    fields: [
      { key: "destinationCode", label: "Code", must: true, fresh: true }, { key: "destinationName", label: "Name", must: true }, { key: "displayName", label: "Full name" }, { key: "destinationType", label: "Kind", kind: "pick", options: PLACE_TYPES, must: true }, { key: "region", label: "Region", must: true },
      { key: "nearestCity", label: "Nearest city" }, { key: "mainAirport", label: "Airport" }, { key: "accessDifficulty", label: "Getting there", kind: "pick", options: ["easy", "moderate", "difficult"], must: true }, { key: "accommodationMultiplier", label: "Stay prices, times", kind: "number", must: true }, { key: "avgStayDays", label: "Usual nights", kind: "number" }, { key: "popularity", label: "Order (0 to 100)", kind: "number", must: true },
      { key: "bestMonths", label: "Best months", kind: "months" }, { key: "peakMonths", label: "Busy months", kind: "months" }, { key: "offPeakMonths", label: "Quiet months", kind: "months" }, { key: "imageUrl", label: "Photo link" }, { key: "officialWebsite", label: "Website" }, about,
    ],
  },
  {
    key: "visas", label: "Visas", one: "visa price", Icon: BadgeCheck, path: "visa-fees", list: "visaFees", entity: "NOLSCOPE_VISA_FEE", add: true, checked: "lastVerified",
    name: (row) => country(row.nationality), under: (row) => `${said(row.visaType)}, ${row.entries} entry`, facts: [["Price", (row) => (Number(row.amount) ? money(row.amount) : "Free")], ["Given", (row) => said(row.processingTime) || "Not set"]],
    fields: [
      { key: "nationality", label: "Passport", kind: "country", must: true, fresh: true }, { key: "visaType", label: "Visa", kind: "pick", options: ["tourist", "business", "multiple-entry", "transit", "visa-free"], must: true, fresh: true }, { key: "amount", label: "Price", kind: "money", must: true }, { key: "entries", label: "Entries", kind: "pick", options: ["single", "double", "multiple"], must: true },
      { key: "durationDays", label: "Days allowed", kind: "number", must: true }, { key: "processingTime", label: "Given", must: true }, about,
    ],
  },
  {
    key: "parks", label: "Park fees", one: "park fee", Icon: Mountain, path: "park-fees", list: "parkFees", entity: "NOLSCOPE_PARK_FEE", add: true, checked: "lastVerified",
    name: (row) => row.parkName, under: (row) => `${said(row.category)}, ${row.region}`, facts: [["Visitor, a day", (row) => money(row.adultForeignerFee)], ["Resident, a day", (row) => money(row.adultResidentFee)]],
    fields: [
      { key: "parkCode", label: "Code", must: true, fresh: true }, { key: "parkName", label: "Name", must: true, fresh: true }, { key: "category", label: "Kind", kind: "pick", options: ["national-park", "conservation-area", "marine-park", "game-reserve"], must: true, fresh: true }, { key: "region", label: "Region", must: true, fresh: true },
      { key: "adultForeignerFee", label: "Visitor", kind: "money", must: true }, { key: "adultResidentFee", label: "Resident", kind: "money", must: true }, { key: "childForeignerFee", label: "Visitor child", kind: "money" }, { key: "childResidentFee", label: "Resident child", kind: "money" }, { key: "vehicleFee", label: "Vehicle", kind: "money" }, { key: "campingFee", label: "Camping, a night", kind: "money" }, { key: "guideFee", label: "Guide", kind: "money" },
      { key: "minimumDays", label: "Fewest days", kind: "number" }, { key: "requiresGuide", label: "Guide required", kind: "yes" }, { key: "officialWebsite", label: "Website" }, about,
    ],
  },
  {
    key: "charges", label: "Government", one: "government charge", Icon: Landmark, path: "government-charges", list: "governmentCharges", entity: "NOLSCOPE_GOVERNMENT_CHARGE", checked: "lastVerified",
    name: (row) => row.name, under: (row) => row.who, facts: [["Visitor", (row) => (row.adultForeignerFee == null ? "Not set" : `${money(row.adultForeignerFee)} a ${row.per}`)], ["Child", (row) => (row.childForeignerFee ? money(row.childForeignerFee) : row.adultForeignerFee == null ? "Not set" : "Free")]],
    fields: [{ key: "adultForeignerFee", label: "Visitor", kind: "money", must: true }, { key: "childForeignerFee", label: "Child", kind: "money" }, { key: "adultResidentFee", label: "Passports left out pay", kind: "money" }, { key: "officialWebsite", label: "Official page" }, about],
  },
  {
    key: "fares", label: "Fares", one: "fare", Icon: Route, path: "transport-routes", list: "routes", entity: "NOLSCOPE_TRANSPORT", add: true, checked: "lastUpdated",
    name: (row) => `${row.fromLocation} to ${row.toLocation}`, under: (row) => [said(row.transportType), row.provider].filter(Boolean).join(", "), facts: [["Usual", (row) => money(row.averageCost)], ["Range", range]],
    fields: [
      { key: "fromLocation", label: "From", must: true, fresh: true }, { key: "toLocation", label: "To", must: true, fresh: true }, { key: "transportType", label: "By", kind: "pick", options: ["flight", "bus", "ferry", "private-car", "shared-taxi", "train"], must: true, fresh: true }, ...three, ...seasons,
      { key: "durationHours", label: "Hours", kind: "number" }, { key: "bookingLeadDays", label: "Book days ahead", kind: "number" }, { key: "provider", label: "Who runs it" }, { key: "frequency", label: "How often" }, about,
    ],
  },
  {
    key: "activities", label: "Activities", one: "activity", Icon: Activity, path: "activities", list: "activities", entity: "NOLSCOPE_ACTIVITY", add: true, checked: "updatedAt",
    name: (row) => row.activityName, under: (row) => `${said(row.category)}, ${row.destination}`, facts: [["Usual", (row) => `${money(row.averageCost)} ${String(row.priceUnit ?? "").replace("per-", "a ")}`], ["Range", range]],
    fields: [
      { key: "activityCode", label: "Code", must: true, fresh: true }, { key: "activityName", label: "Name", must: true }, { key: "destination", label: "Where", must: true }, { key: "category", label: "Kind", kind: "pick", options: ["safari", "water-sports", "cultural", "adventure", "wellness", "dining"], must: true }, ...three, { key: "priceUnit", label: "Priced", kind: "pick", options: ["per-person", "per-group", "per-vehicle"], must: true }, ...seasons, { key: "durationHours", label: "Hours", kind: "number" }, about,
    ],
  },
  {
    key: "rules", label: "Season rules", one: "season rule", Icon: SunSnow, path: "pricing-rules", list: "pricingRules", entity: "NOLSCOPE_PRICING_RULE", checked: "updatedAt",
    name: (row) => said(row.ruleName), under: (row) => (row.destination ? `Only ${row.destination}` : "Everywhere"),
    facts: [["Stay prices", (row) => times(row.priceMultiplier)], ["When", (row) => (row.startMonth && row.endMonth ? (row.startMonth === row.endMonth ? MONTHS[row.startMonth - 1] : `${MONTHS[row.startMonth - 1]} to ${MONTHS[row.endMonth - 1]}`) : row.minTravelers ? `${row.minTravelers} people or more` : row.daysInAdvance ? `Under ${row.daysInAdvance} days ahead` : "Always")]],
    fields: [
      { key: "priceMultiplier", label: "Stay prices, times", kind: "number", must: true }, { key: "seasonName", label: "Season", kind: "pick", options: ["", "peak", "shoulder", "off-peak"] }, { key: "startMonth", label: "From", kind: "month" }, { key: "endMonth", label: "Until", kind: "month" }, { key: "destination", label: "Only in (empty = everywhere)" },
      { key: "minTravelers", label: "From this many people", kind: "number" }, { key: "daysInAdvance", label: "Under this many days ahead", kind: "number" }, { key: "priority", label: "Wins over lower", kind: "number", must: true }, about,
    ],
  },
  {
    key: "sites", label: "Tourism sites", one: "tourism site", Icon: TreePine, path: "tourism-sites", list: "tourismSites", entity: "TOURISM_SITE", add: true, remove: true, checked: "updatedAt",
    name: (row) => row.name, under: (row) => row.country, facts: [["Stays linked", (row) => count(row.propertyCount ?? 0)], ["On the map", (row) => (row.latitude != null && row.longitude != null ? "Yes" : "No point")]],
    fields: [{ key: "name", label: "Name", must: true }, { key: "country", label: "Country", must: true }, { key: "slug", label: "Link name" }, { key: "latitude", label: "Latitude", kind: "number" }, { key: "longitude", label: "Longitude", kind: "number" }, about],
  },
];

export const table = (key: string | null | undefined) => TABLES.find((one) => one.key === key);
export const OLD_AFTER_DAYS = 180;
export const daysSince = (value: unknown) => (value ? Math.floor((Date.now() - new Date(String(value)).getTime()) / 864e5) : null);
