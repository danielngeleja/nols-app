/** The Group Stays form, opened with what the guest already chose. The form checks every value again. */
import type { Region } from "./tzRegions";

const same = (value: string) => value.trim().toUpperCase().replace(/[^A-Z]+/g, " ").trim();

/** A town is not always a region: Moshi is a district of Kilimanjaro. Null when we cannot tell. */
export function regionOfTown(town: string | null | undefined, regions: Region[]): { region: string; district?: string } | null {
  if (!town) return null;
  const region = regions.find((r) => same(r.name) === same(town));
  if (region) return { region: region.id };
  for (const r of regions) {
    const district = r.districts.find((name) => same(name) === same(town));
    if (district) return { region: r.id, district };
  }
  return null;
}

export function groupStayPath({ place, checkIn, checkOut, people, type }: { place?: { region: string; district?: string } | null; checkIn?: string; checkOut?: string; people?: number; type?: string }): string {
  const params = new URLSearchParams();
  if (place) params.set("region", place.region);
  if (place?.district) params.set("district", place.district);
  if (checkIn && checkOut) { params.set("checkIn", checkIn); params.set("checkOut", checkOut); }
  if (people) params.set("people", String(people));
  if (type) params.set("type", type);
  return `/public/group-stays?${params}#group-stay-builder`;
}
