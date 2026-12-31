/**
 * What the public may see of a tour operator.
 *
 * An operator profile also holds review material: legal documents, TIN, licence
 * and permit numbers, the contact person, phone numbers and vehicle plates. So
 * the public copy is built from a list of allowed fields. A new profile field
 * stays private until it is added here on purpose.
 */

const isObject = (v: unknown): v is Record<string, any> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const obj = (v: unknown): Record<string, any> => (isObject(v) ? v : {});
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown): string[] => list(v).filter((x): x is string => typeof x === "string" && x.length > 0);

function pathOf(url: string): string {
  try {
    return decodeURIComponent(url).toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

/** A file from the operator's Documents page (registration, TIN, licences, ID or passport). */
export function isOperatorDocumentUrl(url: string): boolean {
  const path = pathOf(url);
  return path.includes("/agent-documents/") || /\.pdf(?:$|[?#])/.test(path);
}

/** A document, or a photo uploaded to the Proof group. */
export function isReviewOnlyUrl(url: string): boolean {
  return isOperatorDocumentUrl(url) || pathOf(url).includes("/agent-operator/proof/");
}

/** Photo groups travellers see. Proof is for NoLSAF's review, so it is not one. */
const PUBLIC_PHOTO_GROUPS = ["logo", "attractions", "vehicles", "team", "office"] as const;

const PUBLIC_FIELDS = [
  "companyName", "description", "yearsInOperation", "teamSize", "languages",
  "operatingRegions", "registeredParks", "tourismTypes", "tools", "services", "serviceClassification",
  "hasVehicles", "specializations", "addOns", "maxTripsPerDay", "minimumBookingNotice",
  "guidesAvailable", "peakSeasonAvailability",
] as const;
const PUBLIC_VEHICLE_FIELDS = ["id", "type", "quantity", "seatsPerVehicle", "ownedBy", "serviceMode"] as const;
const PUBLIC_SEASON_FIELDS = ["id", "seasonName", "startMonth", "endMonth", "pricePerPerson", "currency", "notes"] as const;
const PUBLIC_PACKAGE_FIELDS = [
  "id", "packageId", "name", "title", "description", "destination", "location", "category", "status",
  "duration", "durationDays", "nights", "minPax", "maxPax", "pricePerPerson", "price", "currency",
  "discountFactor", "discountType", "discountValue", "discountCondition", "discountUnit", "mode",
  "accommodation", "mealPlan", "difficulty", "meetingPoint", "included", "inclusions", "excluded", "exclusions",
  "itinerary", "timelineDays", "notes", "image", "imageUrl", "coverImage", "images", "photos",
] as const;
const PACKAGE_PHOTO_FIELDS = ["image", "imageUrl", "coverImage", "images", "photos"];

function pick(source: unknown, fields: readonly string[]): Record<string, any> {
  const from = obj(source);
  const out: Record<string, any> = {};
  for (const field of fields) if (from[field] !== undefined) out[field] = from[field];
  return out;
}

/** Every address that must stay private, from the approved copy and the working copy. */
function reviewOnlyUrls(...profiles: unknown[]): Set<string> {
  const out = new Set<string>();
  for (const raw of profiles) {
    const profile = obj(raw);
    strings(obj(profile.classifiedPhotos).proof).forEach((url) => out.add(url));
    for (const proof of Object.values(obj(profile.documentProofs))) {
      const url = typeof proof === "string" ? proof : obj(proof).url;
      if (typeof url === "string" && url) out.add(url);
    }
  }
  return out;
}

/**
 * The public copy of an approved profile (the result of publicOperatorProfile).
 * `workingCopy` is the operator's whole saved profile, read only to learn which
 * other addresses are review material.
 */
export function travellerOperatorProfile(approved: Record<string, any>, workingCopy?: unknown): Record<string, any> {
  const hidden = reviewOnlyUrls(approved, workingCopy);
  const shows = (url: unknown): url is string => typeof url === "string" && url.length > 0 && !hidden.has(url) && !isReviewOnlyUrl(url);
  const photos = obj(approved.classifiedPhotos);
  const commissionPercent = approved.commissionPercent ?? obj(approved.services).commissionPercent;
  return {
    ...pick(approved, PUBLIC_FIELDS),
    // One place name, whichever box the operator filled in.
    physicalLocation: String(approved.physicalLocation || approved.businessAddress || ""),
    ...(commissionPercent !== undefined ? { commissionPercent } : {}),
    companyLogoUrl: shows(approved.companyLogoUrl) ? approved.companyLogoUrl : "",
    gallery: strings(approved.gallery).filter(shows),
    classifiedPhotos: Object.fromEntries(PUBLIC_PHOTO_GROUPS.map((group) => [group, strings(photos[group]).filter(shows)])),
    vehicles: list(approved.vehicles).map((vehicle) => pick(vehicle, PUBLIC_VEHICLE_FIELDS)),
    seasonalPrices: list(approved.seasonalPrices).map((season) => pick(season, PUBLIC_SEASON_FIELDS)),
    packageItems: list(approved.packageItems).map((item) => {
      const pkg = pick(item, PUBLIC_PACKAGE_FIELDS);
      for (const field of PACKAGE_PHOTO_FIELDS) {
        if (Array.isArray(pkg[field])) pkg[field] = pkg[field].filter(shows);
        else if (field in pkg && !shows(pkg[field])) delete pkg[field];
      }
      return pkg;
    }),
  };
}

/**
 * The profile with review material out of the photo groups: no legal document
 * in any of them, and no proof photo in the gallery. Older profiles were saved
 * with both. Documents stay on the Documents page (UserDocument).
 */
export function withoutDocumentPhotos<T>(profile: T): T {
  if (!isObject(profile)) return profile;
  const photos = isObject(profile.classifiedPhotos) ? profile.classifiedPhotos : null;
  const hidden = reviewOnlyUrls(profile);
  return {
    ...(profile as Record<string, any>),
    ...(photos
      ? { classifiedPhotos: Object.fromEntries(Object.entries(photos).map(([group, urls]) => [group, Array.isArray(urls) ? strings(urls).filter((url) => !isOperatorDocumentUrl(url)) : urls])) }
      : {}),
    ...(Array.isArray(profile.gallery) ? { gallery: strings(profile.gallery).filter((url) => !hidden.has(url) && !isReviewOnlyUrl(url)) } : {}),
  } as T;
}
