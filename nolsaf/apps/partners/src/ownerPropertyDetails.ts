import { buildPropertyFeatures } from "./screens/property/propertyFeatures";
import { apiRequest } from "@nolsaf/native-ui";
import { hydrateProperty, inventoryTotals, capacityOf } from "./screens/property/propertyContract";
import { fromApiRoomsSpec } from "./screens/property/propertyAdapters";
import type { RoomSpec } from "./screens/property/types";

export type DetailRoom = RoomSpec & { sourceIndex: number };
export type GuestReview = { id: number; rating: number; title?: string | null; comment?: string | null; createdAt?: string; isVerified?: boolean; ownerResponse?: string | null; user?: { name?: string } | null };
export type PropertyReviews = { reviews: GuestReview[]; averageRating: number | null; totalReviews: number };
export type PropertyActivity = { id: number; action: string; actorName?: string; createdAt: string };
export type DetailProperty = ReturnType<typeof normalizePropertyDetails>;
export type PropertyWorkspace = { property: DetailProperty; reviews: PropertyReviews | null; activity: PropertyActivity[] | null; eventStatus: string | null };

const num = (v: unknown): number | null => v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
const obj = (v: unknown): Record<string, any> => { if (typeof v === "string") { try { return obj(JSON.parse(v)); } catch { return {}; } } return v && typeof v === "object" && !Array.isArray(v) ? v : {}; };
export function plainPropertyText(value: unknown): string {
  let text = String(value || ""); for (let i = 0; i < 6; i++) text = text.replace(/&amp;/gi, "&");
  return text.replace(/&#x27;|&#39;|&apos;/gi, "'").replace(/&quot;|&#34;/gi, '"').replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&nbsp;/gi, " ").replace(/<[^>]*>/g, "").trim();
}
export function normalizePropertyDetails(value: unknown) {
  const outer = obj(value); const raw = outer.data && !outer.id ? obj(outer.data) : outer;
  const draft = hydrateProperty(raw); let source = raw.roomsSpec; if (typeof source === "string") { try { source = JSON.parse(source); } catch { source = []; } }
  const rooms: DetailRoom[] = (Array.isArray(source) ? source : []).flatMap((r: unknown, index: number) => fromApiRoomsSpec([r]).map(room => ({ ...room, sourceIndex: index })));
  const photos = [...new Set<string>([...draft.photos, ...(Array.isArray(raw.images) ? raw.images.map((image: any) => image.url).filter((url: unknown) => typeof url === "string") : [])])].filter(url => /^https?:\/\//i.test(url));
  const totals = inventoryTotals(rooms); const monthly = raw.rentalMode === "LONG_STAY";
  const services = obj(raw.services); const tags = Array.isArray(raw.services) ? raw.services : Array.isArray(services.tags) ? services.tags : [];
  const serviceNames: Record<string, string> = { parking: services.parking === "paid" ? "Paid parking" : "Free parking", breakfastIncluded: "Breakfast included", breakfastAvailable: "Breakfast available", restaurant: "Restaurant", bar: "Bar and lounge", pool: "Swimming pool", sauna: "Sauna", laundry: "Laundry", roomService: "Room service", privateChef: "Private chef", security24: "24 hour security", firstAid: "First aid", fireExtinguisher: "Fire extinguisher", onSiteShop: "On site shop", nearbyMall: "Nearby mall", socialHall: "Social hall", sportsGames: "Sports and games", gym: "Gym", playground: "Playground", cleaningService: "Cleaning service" };
  const combinedAmenities = [...new Set<string>([...Object.entries(serviceNames).filter(([key]) => key === "parking" ? ["free", "paid"].includes(services.parking) : services[key] === true).map(([, label]) => label), ...tags.filter((tag: unknown) => typeof tag === "string" && !/^(Payment:|Group stay|Free cancellation|Paid parking \()/i.test(tag)), ...rooms.flatMap(r => r.amenities)])];
  const features = buildPropertyFeatures(combinedAmenities, services, monthly, obj(raw.longStay));
  const amenities = features.groups.flatMap(group => group.features.map(feature => feature.label));
  const lat = num(raw.latitude), lng = num(raw.longitude); const hasPin = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return { raw, draft, rooms, photos, amenities, features, services, monthly, totals, hasPin, latitude: lat, longitude: lng,
    id: Number(raw.id), title: plainPropertyText(raw.title) || "Untitled property", status: String(raw.status || "DRAFT"), description: plainPropertyText(raw.description),
    currency: String(monthly ? raw.longStay?.currency || raw.currency || "TZS" : raw.currency || "TZS"),
    guests: num(raw.maxGuests) ?? totals.guests, bedrooms: num(raw.totalBedrooms) ?? totals.bedrooms, bathrooms: num(raw.totalBathrooms),
    bookings: num(raw._count?.bookings), monthlyTerms: obj(raw.longStay),
    address: [...new Set([draft.apartment, draft.street, draft.ward, draft.city, draft.district, draft.regionName, draft.country].filter(Boolean))].join(", ") };
}
export function normalizePropertyReviews(value: unknown): PropertyReviews {
  const raw = obj(value); const stats = obj(raw.stats || raw); if (!Array.isArray(raw.reviews)) throw new Error("Guest reviews are unavailable.");
  return { reviews: raw.reviews, averageRating: num(stats.averageRating), totalReviews: num(stats.totalReviews) ?? raw.reviews.length };
}
export async function fetchPropertyWorkspace(token: string, id: number): Promise<PropertyWorkspace> {
  const primary = apiRequest(`/api/owner/properties/${id}`, { token });
  const optional = Promise.allSettled([
    apiRequest(`/api/property-reviews/${id}`, { token }),
    apiRequest<PropertyActivity[]>(`/api/owner/properties/${id}/audit-history`, { token }),
    apiRequest<{ status: string }>(`/api/owner/properties/${id}/event-hire`, { token })
  ]);
  const [raw, results] = await Promise.all([primary, optional]);
  const property = normalizePropertyDetails(raw); if (property.id !== id) throw new Error("The API returned a different property. Please reload.");
  const [review, activity, event] = results;
  let reviews: PropertyReviews | null = null; if (review.status === "fulfilled") { try { reviews = normalizePropertyReviews(review.value); } catch { /* Unavailable is distinct from no reviews. */ } }
  return { property, reviews, activity: activity.status === "fulfilled" && Array.isArray(activity.value) ? activity.value : null, eventStatus: event.status === "fulfilled" ? event.value.status : null };
}
export function roomPriceChange(room: DetailRoom, priceText: string, discountText: string) {
  const price = Number(priceText), discount = discountText.trim() ? Number(discountText) : null;
  if (!Number.isFinite(price) || price <= 0 || price > 100_000_000) throw new Error("Enter a nightly price above zero, up to 100,000,000.");
  if (discount !== null && (!Number.isFinite(discount) || discount < 0 || discount > 90)) throw new Error("Discount must be between 0 and 90%.");
  const old = Number(room.pricePerNight); const percent = old > 0 ? ((price - old) / old) * 100 : null;
  return { price, discount: discount && discount > 0 ? discount : null, large: percent !== null && Math.abs(percent) > 40, percent };
}
export async function savePropertyRoomPrice(token: string, id: number, room: DetailRoom, price: string, discount: string, reason: string) {
  const change = roomPriceChange(room, price, discount);
  if (change.large && reason.trim().length < 5) throw new Error("Add a short reason for this price change (at least 5 characters).");
  return apiRequest(`/api/owner/properties/${id}/room-price`, { token, method: "PATCH", body: { roomIndex: room.sourceIndex, pricePerNight: change.price, discountPercent: change.discount, ...(change.large ? { confirmLargeChange: true, reason: reason.trim() } : {}) } });
}
export type ListingHealthItem = { key: "photos" | "description" | "location" | "pricing" | "lease" | "amenities"; label: string; detail: string; ready: boolean };
/** Listing completeness follows the web checklist; inspection never contributes to this score. */
export function listingHealth(p: DetailProperty): ListingHealthItem[] {
  const positive = (value: unknown) => { const n = num(value); return n !== null && n > 0; };
  const priced = p.rooms.filter(room => positive(room.pricePerNight)).length;
  const leaseReady = positive(p.monthlyTerms.minTermMonths) && positive(p.monthlyTerms.upfrontMonths);
  return [
    {key:"photos",label:"Photo gallery",detail:`${p.photos.length} photos · aim for 5 or more`,ready:p.photos.length>=5},
    {key:"description",label:"Description",detail:p.description.length>=150?"A detailed introduction":`${p.description.length} of 150 suggested characters`,ready:p.description.length>=150},
    {key:"location",label:"Map location",detail:p.hasPin?"Exact location pin saved":"Add the property location",ready:p.hasPin},
    {key:"pricing",label:p.monthly?"Monthly rent":p.rooms.length?"Room rates":"Nightly rate",detail:p.monthly?(positive(p.monthlyTerms.monthlyRent)?"Monthly rent saved":"Set rent for the entire home"):p.rooms.length?`${priced} of ${p.rooms.length} room groups priced`:positive(p.raw.basePrice)?"Nightly rate saved":"Set a nightly rate",ready:p.monthly?positive(p.monthlyTerms.monthlyRent):p.rooms.length>0?priced===p.rooms.length:positive(p.raw.basePrice)},
    ...(p.monthly?[{key:"lease" as const,label:"Lease terms",detail:leaseReady?`${p.monthlyTerms.minTermMonths} months minimum · ${p.monthlyTerms.upfrontMonths} upfront`:"Set minimum lease and upfront rent",ready:leaseReady}]:[]),
    {key:"amenities",label:"Amenities",detail:`${p.amenities.length} features listed`,ready:p.amenities.length>=5}
  ];
}
export function listingHealthSummary(p: DetailProperty) {
  const checks=listingHealth(p), complete=checks.filter(item=>item.ready).length;
  return {checks,complete,total:checks.length,score:Math.round(complete/checks.length*100)};
}
export const detailRoomCapacity = capacityOf;

export function listedPropertyRate(p: {rentalMode?: string; longStay?: {monthlyRent?: unknown; currency?: string} | null; roomsSpec?: unknown; basePrice?: unknown; currency?: string | null}) {
  const monthly = p.rentalMode === "LONG_STAY";
  let source = p.roomsSpec; if (typeof source === "string") { try { source = JSON.parse(source); } catch { source = []; } }
  const rates = (Array.isArray(source) ? source : []).map(r => num(r?.pricePerNight)).filter((n): n is number => n !== null && n > 0);
  return { amount: monthly ? num(p.longStay?.monthlyRent) : rates.length ? Math.min(...rates) : num(p.basePrice), currency: monthly ? p.longStay?.currency || p.currency || "TZS" : p.currency || "TZS", period: monthly ? "month" : "night" };
}
