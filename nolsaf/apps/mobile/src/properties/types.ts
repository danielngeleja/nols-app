type RentalMode = "NIGHTLY" | "LONG_STAY";

export type LongStayInspectionCheck = {
  key: string;
  label: string;
  required: boolean;
  result: "PASS" | "FAIL" | "NA" | null;
};

export type LongStayInspectionReport = {
  status: "PENDING" | "IN_REVIEW" | "FOLLOW_UP" | "EXPIRED" | "PASSED";
  visitedOn: string | null;
  reviewedOn: string | null;
  validUntil: string | null;
  checks: LongStayInspectionCheck[];
};

type LongStayRate = { monthlyRent: number; currency: string };

export type LongStayUtility = "water" | "electricity" | "internet" | "security" | "serviceCharge";

export type LongStayDetails = LongStayRate & {
  minTermMonths: number;
  maxTermMonths: number | null;
  upfrontMonths: number;
  furnished: string | null;
  depositAmount: number | null;
  minimumLeasePrice?: {
    monthlyRent: number;
    upfrontMonths: number;
    tenantFee: number;
    bookingAmount: number;
    balanceDue: number;
  } | null;
  discounts?: { m6?: number | null; m12?: number | null } | null;
  utilities?: Partial<Record<LongStayUtility, "INCLUDED" | "TENANT">>;
  billEstimates?: Partial<Record<LongStayUtility, number | null>> | null;
  noticePeriodDays?: number;
  residencyRules?: {
    petsAllowed: boolean; maxOccupants: number;
    /** The tenants' own rules, where a nightly place is also let by the month. */
    smokingPolicy?: string | null; overnightGuests?: string | null; overnightNights?: number | null; quietHours?: string | null; other?: string | null;
    /** Photos of each home let by the month, by what they show. */ monthlyPhotos?: Array<{ roomCode: string | null; photos: Array<{ url: string; area: string }> }> | null;
    /** Things only monthly tenants get. */ monthlyAmenities?: Array<{ roomCode: string | null; items: string[] }> | null } | null;
  availableFrom: string | null;
  availableNow: boolean;
  reserved: boolean;
  open?: boolean;
  inspectionReport: LongStayInspectionReport;
};

/** One unit type let by the month, on its own rent and dates. `room` is empty for the whole place. */
type MonthlyOption = Pick<LongStayDetails, "monthlyRent" | "depositAmount" | "minimumLeasePrice" | "availableFrom" | "availableNow" | "reserved" | "open"> & {
  room?: { code: string; label: string; total: number; monthly: number } | null;
};
export type MonthlyOffer = LongStayDetails & Pick<MonthlyOption, "room"> & { options?: MonthlyOption[] };

export type FurnishingKind = "FURNISHED" | "SEMI" | "UNFURNISHED";
export type FurnitureKey = "BED" | "WARDROBE" | "SEATING" | "TABLE" | "COOKING" | "FRIDGE";
/** STAYS: in the home. BRING: the tenant's own. PART: some of it stays, or only some of the homes have it. */
export type FurnitureAt = "STAYS" | "BRING" | "PART";
export type FurnitureItem = { key: FurnitureKey; at: FurnitureAt };
export type FurnishingCard = { kind: FurnishingKind; items: FurnitureItem[] };
type MonthlyCard = LongStayRate & { inspected: boolean; /** Absent from an older API. */ furnishing?: FurnishingCard | null };

export type PublicPropertyCard = {
  id: number;
  slug: string;
  title: string;
  type: string;
  location: string;
  regionName: string | null;
  district: string | null;
  ward: string | null;
  city: string | null;
  country: string | null;
  parkPlacement: "INSIDE" | "NEARBY" | null;
  primaryImage: string | null;
  /** Optional gallery. The list endpoint usually sends one image; when more are
   *  present the card auto slides through them. */
  images?: string[] | null;
  /** What the chosen dates mean for this place. Set only when dates are chosen and it was checked. */
  stayNote?: { words: string; free: boolean } | null;
  /** What guests gave it, or null while it has no review. */
  rating?: { average: number; count: number } | null;
  services: unknown;
  basePrice: number | null;
  currency: string | null;
  maxGuests: number | null;
  totalBedrooms: number | null;
  totalBathrooms: number | null;
  /** Every size this place lets, in bedrooms; 0 is a private room. */
  bedroomSizes?: number[] | null;
  /** The size that was searched for; basePrice is then that size's own price. */
  matchedBedrooms?: number | null;
  rentalMode?: RentalMode;
  longStay?: MonthlyCard | null;
  /** A nightly place that is also let by the month. */
  monthly?: MonthlyCard | null;
  /** Which of the two this search is about. */
  stayView?: "night" | "month";
};

export type RoomSpec = {
  bookingMode?: "ROOM" | "ENTIRE_UNIT";
  /** "UNIT": one of several separate, identical units sold whole (web lib/propertyBookingMode.ts).
   *  roomsCount is then how many of these units exist. */
  unitStyle?: "UNIT" | null;
  roomType?: string;
  name?: string;
  code?: string;
  price?: number | string;
  pricePerNight?: number | string;
  count?: number;
  quantity?: number;
  maxGuests?: number;
  capacity?: number;
  maxGuestsPerUnit?: number;
  includedGuests?: number;
  extraGuestFee?: number;
  bedrooms?: Array<{ name?: string; beds?: Record<string, number | string | null | undefined>; sleeps?: number; wardrobe?: boolean; tenantBrings?: string[] }>;
  beds?: number | Record<string, number | string | null | undefined>;
  images?: string[];
  roomImages?: string[];
  [key: string]: unknown;
};

export type PublicPropertyDetail = {
  id: number;
  slug: string;
  title: string;
  type: string;
  status: string;
  description: string | null;
  buildingType: string | null;
  totalFloors: number | null;
  regionName: string | null;
  district: string | null;
  ward: string | null;
  city: string | null;
  street: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  /** The public API shifts private-home coordinates and withholds their street. */
  locationPrecision?: "EXACT" | "APPROXIMATE";
  locationRadiusMeters?: number | null;
  images: string[];
  /** Owner-assigned areas keyed by the public gallery image URL. */
  photoAreas?: Record<string, string> | null;
  basePrice: number | null;
  currency: string | null;
  maxGuests: number | null;
  totalBedrooms: number | null;
  totalBathrooms: number | null;
  services: unknown;
  roomsSpec: RoomSpec[];
  rentalMode?: RentalMode;
  longStay?: MonthlyOffer | null;
  /** A nightly place that is also let by the month. */
  monthly?: MonthlyOffer | null;
  /**
   * Link to the property's public read-only NRMS menu preview. Present only
   * when NRMS is active on the property and the owner turned the public menu
   * on; the API resolves it to the property's PREVIEW order point.
   */
  nrmsMenuUrl?: string | null;
  physicalVerification?: {
    status: "VERIFIED" | "PENDING";
    verifiedAt: string | null;
    verifiedBy: string | null;
    verifiedByRole: string | null;
    method: string;
    note: string | null;
    checklist: string[];
    verificationUrl?: string | null;
    qrCodeDataUrl?: string | null;
  };
};

/** Shape returned by GET /api/public/properties/verification?token=... */
export type PropertyVerificationCertificate = {
  issuer: string;
  /** Unguessable reference (NLS-XXXX-XXXX-X), never a row id. */
  reference: string;
  /** Hash of the printed fields, for comparing a printout with the live check. */
  fingerprint: string;
  property: {
    title: string;
    type: string;
    location: string;
    operator?: string | null;
  };
  verification: {
    status: "VERIFIED";
    verifiedAt: string | null;
    verifiedBy: string;
    reviewerCode?: string | null;
    method: string;
    note: string;
    checklist: string[];
    lastRefreshedAt: string | null;
  };
};

export type PropertyVerificationResponse = {
  ok: boolean;
  valid?: boolean;
  certificate?: PropertyVerificationCertificate;
};

export type PropertyListResponse = {
  items: PublicPropertyCard[];
  total: number;
  page: number;
  pageSize: number;
  /** Places per size, when asked with sizes: 1. */
  sizes?: Record<string, number>;
  warning?: string;
};

export type PropertySearchParams = {
  rental?: "nightly" | "long-stay";
  q?: string;
  region?: string;
  district?: string;
  city?: string;
  types?: string;
  guests?: number;
  minPrice?: number;
  maxPrice?: number;
  rentCurrency?: "TZS" | "USD";
  minBedrooms?: number;
  /** Nightly homes: "0" a private room, "1" to "3" exactly, "4" four or more. */
  bedrooms?: string;
  sizes?: 1;
  /** Only places with a room free for every night. */
  checkIn?: string;
  checkOut?: string;
  /** Comma separated service names every result must have. */
  services?: string;
  leaseMonths?: number;
  furnishing?: FurnishingKind;
  inspectedOnly?: boolean;
  noDeposit?: boolean;
  paymentModes?: string;
  page?: number;
  pageSize?: number;
  sort?: "newest" | "price_asc" | "price_desc";
};

export type PublicHomeSummary = {
  propertyTypes?: {
    counts?: Record<string, number | null>;
    samples?: Record<string, PublicPropertyCard | null>;
  };
};

export type SavedPropertyItem = {
  id: number;
  slug: string;
  title: string;
  location: string;
  primaryImage: string | null;
  basePrice: number | null;
  currency: string | null;
  services: unknown;
  savedAt: string;
  sharedAt: string | null;
};

export type SavedPropertyListResponse = {
  ok: boolean;
  items: SavedPropertyItem[];
  total: number;
  page: number;
  pageSize: number;
};
