/**
 * Photos of the homes a nightly listing also lets by the month. The listing's
 * own gallery shows a building of nightly rooms; a tenant must see the home
 * they sign for. The owner says which photos show it, from the listing or
 * added here, and what each one shows. Kept in residencyRules.monthlyPhotos.
 */
import { isOurEventPhotoUrl } from "../eventHire.js";
import { LONG_STAY_REQUIRED_AREAS, PHOTO_AREA_LABELS, sanitizePhotoAreas, type PhotoArea } from "../photoAreas.js";
import { effectiveRoomSelectionCode, roomsSpecEntries } from "../roomSelectionCode.js";

export type MonthlyPhoto = { url: string; area: PhotoArea };
export type MonthlyPhotoGroup = { roomCode: string | null; photos: MonthlyPhoto[] };
export type ListingPhoto = { url: string; area: PhotoArea | null };

function urls(value: unknown): string[] {
  let list = value;
  if (typeof list === "string") { try { list = JSON.parse(list); } catch { return []; } }
  return Array.isArray(list) ? [...new Set(list.filter((url): url is string => typeof url === "string" && /^https?:\/\//i.test(url)))] : [];
}

function labelled(photos: unknown, areas: unknown): ListingPhoto[] {
  const list = urls(photos), map = sanitizePhotoAreas(areas, list) ?? {};
  return list.map(url => ({ url, area: map[url] ?? null }));
}

/** What the listing already shows: each room's own photos, and the shared gallery without them. */
export function listingPhotos(property: { photos?: unknown; photoAreas?: unknown; roomsSpec?: unknown }) {
  const rooms = roomsSpecEntries(property.roomsSpec).map((room: any) => ({ code: effectiveRoomSelectionCode(room) as string, photos: labelled(room?.roomImages, room?.roomPhotoAreas) }));
  const own = new Set(rooms.flatMap(room => room.photos.map(photo => photo.url)));
  return { rooms, shared: labelled(property.photos, property.photoAreas).filter(photo => !own.has(photo.url)) };
}

/** Only photos of this listing or stored by NoLSAF, each home once. */
export function monthlyPhotosInputRefusal(property: { photos?: unknown; photoAreas?: unknown; roomsSpec?: unknown }, codes: Array<string | null>, groups: MonthlyPhotoGroup[] | undefined, trusted: (url: string) => boolean = isOurEventPhotoUrl): string | null {
  const left = new Set(codes), listing = listingPhotos(property);
  const known = new Set([...listing.shared, ...listing.rooms.flatMap(room => room.photos)].map(photo => photo.url));
  for (const { roomCode, photos } of groups ?? []) {
    if (!codes.includes(roomCode)) return "These photos are for a home that is not let by the month.";
    if (!left.delete(roomCode)) return "Add photos only once per monthly home.";
    if (photos.some(({ url }) => !known.has(url) && !trusted(url))) return "One photo was not uploaded here. Remove it and add it again.";
  }
  return null;
}

/** Every home let by the month shows its bedroom, bathroom and kitchen. Null when it does. */
export function monthlyPhotosRefusal(homes: Array<{ code: string | null; label: string }>, groups: MonthlyPhotoGroup[] | undefined): string | null {
  for (const { code, label } of homes) {
    const shown = new Set((groups ?? []).find(group => group.roomCode === code)?.photos.map(photo => photo.area));
    const missing = LONG_STAY_REQUIRED_AREAS.filter(area => !shown.has(area)).map(area => PHOTO_AREA_LABELS[area].toLowerCase());
    if (missing.length) return `Tenants need to see the home they rent. Add ${missing.join(", ")} photos${code ? ` for ${label}` : ""}.`;
  }
  return null;
}
