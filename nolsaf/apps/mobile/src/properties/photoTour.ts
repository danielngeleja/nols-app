import type { RoomSpec } from "./types";

export type PhotoTourSection = {
  title: string;
  imageIndexes: number[];
};

// Put the spaces tenants check first at the start of the category bar.
const HOME_PHOTO_AREAS = new Map<string, string>([
  ["KITCHEN", "Kitchen"],
  ["LIVING", "Living room"],
  ["BEDROOM", "Bedrooms"],
  ["BATHROOM", "Bathrooms"],
  ["DINING", "Dining"],
  ["ENTRANCE", "Entrance"],
  ["OUTSIDE", "Outside"],
  ["BALCONY", "Balcony or terrace"],
  ["GARDEN", "Garden or outdoors"],
  ["PARKING", "Parking"],
  ["LAUNDRY", "Laundry"],
  ["WORKSPACE", "Workspace"],
  ["EVENT_SPACE", "Event space"],
  ["OTHER", "Home overview"]
]);

function namedRoomArea(room: RoomSpec): string | undefined {
  if (room.bookingMode === "ENTIRE_UNIT") return undefined;
  for (const name of [room.name, room.roomType]) {
    const label = typeof name === "string" ? name.trim().toLowerCase() : "";
    if (/^(?:private )?kitchen(?:ette)?$/.test(label)) return "KITCHEN";
    if (/^(?:living|sitting) room$/.test(label)) return "LIVING";
    if (/^(?:bedroom|bathroom)(?: \d+)?$/.test(label)) return label.split(" ")[0].toUpperCase();
    if (/^dining(?: room| area)?$/.test(label)) return "DINING";
  }
}

function homeRoomTitle(room: RoomSpec): string {
  const title = roomTitle(room);
  if (room.bookingMode === "ENTIRE_UNIT" || /^(?:entire )?(?:apartment|flat|house|home|villa|unit)$/i.test(title)) {
    return "Inside the home";
  }
  return title;
}

export function buildLongStayPhotoTourSections(
  images: string[],
  roomsSpec: RoomSpec[],
  photoAreas: Record<string, string> | null
): PhotoTourSection[] {
  const grouped = new Map<string, number[]>();
  const roomAreas = new Map<string, string>();
  for (const room of roomsSpec) {
    const area = namedRoomArea(room);
    if (!area || !Array.isArray(room.roomImages)) continue;
    for (const url of room.roomImages) {
      if (!roomAreas.has(url)) roomAreas.set(url, area);
    }
  }

  images.forEach((url, index) => {
    const explicit = photoAreas?.[url];
    const area = explicit && HOME_PHOTO_AREAS.has(explicit) ? explicit : roomAreas.get(url) ?? "OTHER";
    const indexes = grouped.get(area) ?? [];
    indexes.push(index);
    grouped.set(area, indexes);
  });

  if (!grouped.size || (grouped.size === 1 && grouped.has("OTHER"))) {
    return buildRoomPhotoTourSections(images, roomsSpec, homeRoomTitle, "Home overview");
  }

  const sections: PhotoTourSection[] = [];
  for (const [area, title] of HOME_PHOTO_AREAS) {
    const imageIndexes = grouped.get(area);
    if (imageIndexes?.length) sections.push({ title, imageIndexes });
  }
  return sections;
}

function roomTitle(room: RoomSpec): string {
  for (const value of [room.roomType, room.name, room.code]) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "Rooms";
}

/** Keep every public gallery image once, using room metadata only where it exists. */
export function buildPhotoTourSections(images: string[], roomsSpec: RoomSpec[]): PhotoTourSection[] {
  return buildRoomPhotoTourSections(images, roomsSpec, roomTitle);
}

function buildRoomPhotoTourSections(
  images: string[],
  roomsSpec: RoomSpec[],
  labelRoom: (room: RoomSpec) => string,
  overviewTitle?: string
): PhotoTourSection[] {
  const indexByUrl = new Map(images.map((url, index) => [url, index]));
  const assigned = new Set<number>();
  const roomGroups = new Map<string, number[]>();

  for (const room of roomsSpec) {
    const urls = Array.isArray(room.roomImages) ? room.roomImages : [];
    for (const url of urls) {
      const index = indexByUrl.get(url);
      if (index === undefined || assigned.has(index)) continue;
      assigned.add(index);
      const title = labelRoom(room);
      const group = roomGroups.get(title) ?? [];
      group.push(index);
      roomGroups.set(title, group);
    }
  }

  const propertyImages = images.map((_, index) => index).filter((index) => !assigned.has(index));
  const sections: PhotoTourSection[] = [];
  if (propertyImages.length) {
    sections.push({ title: overviewTitle ?? (roomGroups.size ? "Property photos" : "Photos"), imageIndexes: propertyImages });
  }
  for (const [title, imageIndexes] of roomGroups) sections.push({ title, imageIndexes });
  return sections;
}
