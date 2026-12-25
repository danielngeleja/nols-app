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

/** `share`: people in a room, so both pages count the same rooms. `back`: the event page to return to. */
export function groupStayPath({ place, checkIn, checkOut, people, share, type, back }: { place?: { region: string; district?: string } | null; checkIn?: string; checkOut?: string; people?: number; share?: number; type?: string; back?: string }): string {
  const params = new URLSearchParams();
  if (place) params.set("region", place.region);
  if (place?.district) params.set("district", place.district);
  if (checkIn && checkOut) { params.set("checkIn", checkIn); params.set("checkOut", checkOut); }
  if (people) params.set("people", String(people));
  if (share) params.set("share", String(share));
  if (type) params.set("type", type);
  if (back) params.set("returnTo", back);
  return `/public/group-stays?${params}#group-stay-builder`;
}
