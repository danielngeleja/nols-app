/** Photos of a home a nightly listing also lets by the month. The API rule is in apps/api/src/lib/longStay/monthlyPhotos.ts. */
import { LONG_STAY_REQUIRED_AREAS, type PhotoArea } from "./photoAreas";

export type MonthlyPhoto = { url: string; area: PhotoArea };
export type MonthlyPhotoGroup = { roomCode: string | null; photos: MonthlyPhoto[] };
export type ListingPhoto = { url: string; area: PhotoArea | null };
export const MOST_MONTHLY_PHOTOS = 20;

/** Saved albums in one shape, whatever order the database returned the keys in. */
export const savedAlbums = (groups: MonthlyPhotoGroup[] | null | undefined): MonthlyPhotoGroup[] => (groups ?? []).map(({ roomCode, photos }) => ({ roomCode, photos: photos.map(({ url, area }) => ({ url, area })) }));

/** What a tenant cannot see yet of one home. */
export const missingAreas = (photos: MonthlyPhoto[]) => LONG_STAY_REQUIRED_AREAS.filter((area) => !photos.some((photo) => photo.area === area));

/** Listing photos not in the album, each once, those already named first. */
export function offered(listing: ListingPhoto[], album: MonthlyPhoto[]): ListingPhoto[] {
  const seen = new Set(album.map(({ url }) => url));
  return listing.filter(({ url }) => !seen.has(url) && seen.add(url)).sort((a, b) => Number(!a.area) - Number(!b.area));
}

/** The gallery a tenant opens on: this home first, then the rest of the place. The other homes' own photos are left out. */
export function tenantGallery(images: string[], groups: MonthlyPhotoGroup[] | null | undefined, roomCode: string | null, otherHomes: string[] = []) {
  const mine = groups?.find((group) => group.roomCode === roomCode)?.photos ?? [];
  if (!mine.length) return { images, areas: null };
  const own = new Set(mine.map(({ url }) => url)), others = new Set([...otherHomes, ...(groups ?? []).filter((group) => group.roomCode !== roomCode).flatMap((group) => group.photos.map(({ url }) => url))]);
  return { images: [...own, ...images.filter((url) => !own.has(url) && !others.has(url))], areas: Object.fromEntries(mine.map(({ url, area }) => [url, area])) as Record<string, PhotoArea> };
}
