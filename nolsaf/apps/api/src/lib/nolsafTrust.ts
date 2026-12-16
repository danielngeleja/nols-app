/**
 * NoLSAF trust: one number per trip that says where NoLSAF stands on it.
 *
 * Travellers see the result (a score out of 100 and one word) and the parts it is built from.
 * The score is built here, on the server, so web and app show the same thing and nobody can
 * change it on a device.
 *
 *   NoLSAF review         20   approved by NoLSAF review and still active
 *   Park licences         15   the operator is registered for the parks on this trip's route
 *   Trip plan             15   how fully the trip is described (timed days, inclusions, price, photo)
 *   Operator level        20   operator level (Bronze to Platinum) or completed trips
 *   Traveller reviews     30   ratings from trips that were picked up and finished (this trip
 *                              first, the operator's other trips when this one has none yet)
 *
 * A verified operator has a score from its first day: the vetting NoLSAF did is real. Until
 * travellers have rated a trip, the reviews part is reported as null ("still to come") and adds
 * nothing, so a new operator never scores above what it has earned. An operator NoLSAF has not
 * verified gets no number at all.
 */

export const TRUST_PART_MAX = { review: 20, licences: 15, plan: 15, level: 20, travellers: 30 } as const;

export type NolsafTrustParts = {
  review: number;
  licences: number;
  plan: number;
  level: number;
  /** Null until travellers have rated a finished trip. */
  travellers: number | null;
};

export type NolsafTrust = {
  score: number | null;
  label: "Exceptional" | "Strong" | "Good" | "Building" | "New";
  finishedTrips: number;
  parts: NolsafTrustParts | null;
};

type Confidence = {
  score?: number;
  allTime?: { completedTimelines?: number };
  packageTripConfidence?: Record<string, { score?: number; totalRatings?: number }>;
};

function obj(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, any>) : {};
}

function arr(value: unknown): any[] {
  return Array.isArray(value) ? value : [];
}

const LEVEL_POINTS: Record<string, number> = { BRONZE: 8, SILVER: 12, GOLD: 16, PLATINUM: 20 };

function trackRecord(level: string | null | undefined, completedTrips: number) {
  const byLevel = LEVEL_POINTS[String(level || "").toUpperCase()] ?? 0;
  const byTrips = Math.min(1, Math.max(0, completedTrips) / 50) * 20;
  return Math.round(Math.max(byLevel, byTrips));
}

/** First word of a place, lower case: "Serengeti National Park" -> "serengeti". */
function placeKey(value: unknown) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .trim()
    .split(/\s+/)[0] || "";
}

function parkLicences(registeredParks: unknown, destination: unknown) {
  const parks = arr(registeredParks).map(placeKey).filter(Boolean);
  if (!parks.length) return 0;
  const stops = String(destination ?? "")
    .split(/\s*(?:,|&|\band\b|\/|->|→|\s-\s)\s*/i)
    .map(placeKey)
    .filter(Boolean);
  return stops.some((stop) => parks.includes(stop)) ? 15 : 8;
}

function planClarity(pkg: Record<string, any>, profile: Record<string, any>) {
  const days = arr(pkg.itinerary || pkg.timelineDays);
  const timedDays = days.filter((d) => arr(obj(d).events).length > 0 || arr(obj(d).timeline).length > 0).length;
  const included = arr(pkg.included || pkg.inclusions).length;
  const excluded = arr(pkg.excluded || pkg.exclusions).length;
  const price = Number(pkg.pricePerPerson || pkg.price || 0) > 0;
  // Trips are shown with the operator's destination photos, so those count as the trip's photo.
  const photo = Boolean(pkg.image || pkg.imageUrl || pkg.coverImage || arr(pkg.images).length || arr(obj(profile.classifiedPhotos).attractions).length);
  let points = 0;
  if (days.length) points += timedDays >= days.length ? 5 : timedDays > 0 ? 3 : 1;
  if (included >= 3) points += 3;
  else if (included > 0) points += 1;
  if (excluded > 0) points += 2;
  if (price) points += 3;
  if (photo) points += 2;
  return points;
}

function labelFor(score: number): NolsafTrust["label"] {
  if (score >= 85) return "Exceptional";
  if (score >= 70) return "Strong";
  if (score >= 55) return "Good";
  return "Building";
}

function packageKey(pkg: Record<string, any>) {
  return String(pkg.id ?? pkg.packageId ?? "").trim();
}

/**
 * Trust for every approved trip of one operator, keyed by package id (the id the apps already
 * use to open a trip). Packages without an id are skipped; they cannot be opened either.
 */
export function nolsafTrustByPackage(input: {
  verified: boolean;
  level: string | null | undefined;
  totalCompletedTrips: number | null | undefined;
  profile: unknown;
  tripConfidence: Confidence | null | undefined;
}): Record<string, NolsafTrust> {
  const profile = obj(input.profile);
  const confidence = input.tripConfidence || {};
  const finishedTrips = Number(confidence.allTime?.completedTimelines || 0);
  const operatorConfidence = Number(confidence.score || 0);
  const ratedAnywhere = Object.values(confidence.packageTripConfidence || {}).some((c) => Number(c?.totalRatings || 0) > 0);
  const level = trackRecord(input.level, Number(input.totalCompletedTrips || 0));
  const out: Record<string, NolsafTrust> = {};

  for (const raw of arr(profile.packageItems)) {
    const pkg = obj(raw);
    const key = packageKey(pkg);
    if (!key) continue;

    if (!input.verified) {
      out[key] = { score: null, label: "New", finishedTrips, parts: null };
      continue;
    }

    const own = confidence.packageTripConfidence?.[key];
    const travellerScore = own && Number(own.totalRatings || 0) > 0 ? Number(own.score || 0) : ratedAnywhere ? operatorConfidence : null;
    const parts: NolsafTrustParts = {
      review: TRUST_PART_MAX.review,
      licences: parkLicences(profile.registeredParks, pkg.destination || pkg.location),
      plan: planClarity(pkg, profile),
      level,
      travellers: travellerScore == null ? null : Math.round((Math.min(100, Math.max(0, travellerScore)) / 100) * TRUST_PART_MAX.travellers)
    };
    const score = Math.min(100, Math.max(0, parts.review + parts.licences + parts.plan + parts.level + (parts.travellers ?? 0)));
    out[key] = { score, label: labelFor(score), finishedTrips, parts };
  }
  return out;
}
