import { apiRequest } from "../lib/apiClient";
import { AvailabilityRoomFilter, buildAvailabilityRangePath } from "./availability";
import { PropertyListResponse, PropertySearchParams, PropertyVerificationResponse, PublicHomeSummary, PublicPropertyCard, PublicPropertyDetail, SavedPropertyListResponse } from "./types";

export async function fetchPublicProperties(params: PropertySearchParams = {}) {
  const query = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value == null || value === "") return;
    query.set(key, String(value));
  });

  const qs = query.toString();
  return apiRequest<PropertyListResponse>(`/api/public/properties${qs ? `?${qs}` : ""}`);
}

export type PropertyReview = {
  id: number;
  rating: number;
  title: string | null;
  comment: string | null;
  categoryRatings: Record<string, number> | null;
  isVerified: boolean;
  ownerResponse: string | null;
  ownerResponseAt: string | null;
  createdAt: string;
  user: { id: number; name: string | null } | null;
};

export type PropertyReviewsResponse = {
  reviews: PropertyReview[];
  stats: {
    totalReviews: number;
    averageRating: number;
    ratingDistribution: Record<string, number>;
    categoryAverages: Record<string, number> | null;
  };
};

export async function fetchPropertyReviews(propertyId: number) {
  return apiRequest<PropertyReviewsResponse>(`/api/property-reviews/${propertyId}`);
}

export type CreateReviewInput = {
  propertyId: number;
  rating: number;
  title?: string;
  comment?: string;
  categoryRatings?: Record<string, number>;
  bookingId?: number;
};

export async function createPropertyReview(token: string, input: CreateReviewInput) {
  return apiRequest<PropertyReview>("/api/property-reviews", { method: "POST", token, body: input });
}

export async function fetchPropertyDetail(idOrSlug: string | number) {
  // The endpoint wraps the detail as { property: {...} }.
  const response = await apiRequest<{ property: PublicPropertyDetail }>(`/api/public/properties/${idOrSlug}`);
  return response.property;
}

export type CitySummaryItem = { city: string; count: number | null; sample: PublicPropertyCard | null };

/**
 * Listing count and newest card for each city in one request. Falls back to
 * one list call per city (a few at a time) against an API that predates the
 * summary endpoint, so the landing screen works during a staged rollout.
 */
export async function fetchCitySummary(cities: string[]): Promise<CitySummaryItem[]> {
  try {
    const res = await apiRequest<{ items: CitySummaryItem[] }>(`/api/public/properties/city-summary?cities=${encodeURIComponent(cities.join(","))}`);
    if (Array.isArray(res?.items)) return res.items;
  } catch {
    // Older API: fall through to the per-city path.
  }
  const out: CitySummaryItem[] = [];
  for (let i = 0; i < cities.length; i += 4) {
    const batch = await Promise.all(
      cities.slice(i, i + 4).map(async (city) => {
        try {
          const r = await fetchPublicProperties({ city, page: 1, pageSize: 1, sort: "newest" });
          return { city, count: r.total ?? 0, sample: r.items?.[0] ?? null };
        } catch {
          return { city, count: null, sample: null };
        }
      })
    );
    out.push(...batch);
  }
  return out;
}

export type ParkSummaryItem = { slug: string; name: string; country: string; stays: number; image: string | null };

/** Parks with approved stays linked to them, busiest first. Empty when none, or on an older API. */
export async function fetchParkSummary(limit = 8): Promise<ParkSummaryItem[]> {
  try {
    const res = await apiRequest<{ items: ParkSummaryItem[] }>(`/api/public/properties/park-summary?limit=${limit}`);
    return Array.isArray(res?.items) ? res.items.filter((item) => item?.name && item.stays > 0) : [];
  } catch {
    return [];
  }
}

export async function fetchPublicPropertiesHomeSummary() {
  return apiRequest<PublicHomeSummary>("/api/public/properties/home-summary");
}

/**
 * Public, no-login property certificate lookup. The API re-checks the database on every
 * call, so a token stays readable while the property is approved and verified, and starts
 * returning `valid: false` the moment either stops being true.
 */
export async function fetchPropertyVerification(token: string) {
  return apiRequest<PropertyVerificationResponse>(
    `/api/public/properties/verification?token=${encodeURIComponent(token)}`
  );
}

/** Pulls the `t` (or `token`) query parameter out of a /verify/property certificate link. */
export function extractPropertyVerificationToken(url: string | null | undefined): string | null {
  const raw = String(url || "").trim();
  if (!raw) return null;
  const match = raw.match(/[?&](?:t|token)=([^&#]+)/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]) || null;
  } catch {
    return match[1] || null;
  }
}

export type AvailabilityResponse = {
  date: string;
  items: Array<{ id: number; roomsAvailable: number | null; totalRooms: number | null }>;
};

/** Rooms free for every night between two days, for the given property ids. */
export async function fetchPropertiesAvailability(ids: number[], checkIn: string, checkOut: string) {
  const query = new URLSearchParams({ ids: ids.join(","), checkIn, checkOut });
  return apiRequest<AvailabilityResponse>(`/api/public/properties/availability?${query.toString()}`);
}

/** Rooms available for a check in to check out range for one property, optionally
 * narrowed by exact stable room code or a legacy room type. */
export async function fetchAvailabilityRange(
  id: number,
  checkIn: string,
  checkOut: string,
  filter: AvailabilityRoomFilter = {}
) {
  return apiRequest<AvailabilityResponse>(buildAvailabilityRangePath(id, checkIn, checkOut, filter));
}

/** List the authenticated traveller's saved properties. */
export async function fetchSavedProperties(token: string, params: { page?: number; pageSize?: number } = {}) {
  const query = new URLSearchParams();
  query.set("page", String(params.page ?? 1));
  query.set("pageSize", String(params.pageSize ?? 50));
  return apiRequest<SavedPropertyListResponse>(`/api/customer/saved-properties?${query.toString()}`, { token });
}

/** Save a property to favorites. */
export async function saveProperty(token: string, propertyId: number) {
  return apiRequest<{ ok: boolean; data?: { id: number; slug: string; title: string; savedAt: string } }>(
    "/api/customer/saved-properties",
    { token, method: "POST", body: { propertyId } }
  );
}

/** Remove a property from the saved list. */
export async function unsaveProperty(token: string, propertyId: number) {
  return apiRequest<{ ok: boolean; message?: string }>(`/api/customer/saved-properties/${propertyId}`, { token, method: "DELETE" });
}
