import * as FileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";
import { freshPropertyDraft } from "./propertyContract";
import { fromApiRoomsSpec } from "./propertyAdapters";
import type { PropertyDraft } from "./types";

export type StoredPropertyDraft = { version: 4; draft: PropertyDraft; step: number; savedId: number | null };
const key = (userId: number) => `nolsaf-partners-property-draft-${userId}`;
export function normalizeStoredPropertyDraft(value: unknown): StoredPropertyDraft | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<StoredPropertyDraft>; if (!raw.draft || typeof raw.draft !== "object") return null;
  const defaults = freshPropertyDraft(); const draft = raw.draft;
  return { version: 4, step: Number.isInteger(raw.step) ? Math.min(8, Math.max(1, raw.step!)) : 1, savedId: Number.isSafeInteger(raw.savedId) && Number(raw.savedId) > 0 ? Number(raw.savedId) : null,
    draft: { ...defaults, ...draft, services: { ...defaults.services, ...draft.services, nearbyFacilities: Array.isArray(draft.services?.nearbyFacilities) ? draft.services.nearbyFacilities : [] }, houseRules: { ...defaults.houseRules, ...draft.houseRules }, longStay: { ...defaults.longStay, ...draft.longStay, utilities: { ...defaults.longStay.utilities, ...draft.longStay?.utilities }, discounts: { ...defaults.longStay.discounts, ...draft.longStay?.discounts } }, roomsSpec: fromApiRoomsSpec(draft.roomsSpec?.map(r => ({ ...r, roomType: r.type, roomsCount: r.count, roomImages: r.photos, otherAmenities: r.amenities, bathItems: r.bathroomItems, roomDescription: r.description, bathPrivate: r.bathroomPrivate ? "yes" : "no", smoking: r.smokingAllowed ? "yes" : "no" }))), photos: Array.isArray(draft.photos) ? draft.photos : [], photoAreas: draft.photoAreas || {}, eventPhotos: Array.isArray(draft.eventPhotos) ? draft.eventPhotos : [] }
  };
}
export async function loadPropertyDraft(userId: number): Promise<StoredPropertyDraft | null> {
  try {
    const raw = Platform.OS === "web" ? window.localStorage.getItem(key(userId)) : FileSystem.documentDirectory ? await FileSystem.readAsStringAsync(`${FileSystem.documentDirectory}${key(userId)}.json`) : null;
    return raw ? normalizeStoredPropertyDraft(JSON.parse(raw)) : null;
  } catch { return null; }
}
export async function storePropertyDraft(userId: number, draft: PropertyDraft, step: number, savedId: number | null) {
  const text = JSON.stringify({ version: 4, draft, step, savedId });
  if (Platform.OS === "web") window.localStorage.setItem(key(userId), text);
  else if (FileSystem.documentDirectory) await FileSystem.writeAsStringAsync(`${FileSystem.documentDirectory}${key(userId)}.json`, text);
}
export async function clearPropertyDraft(userId: number) {
  if (Platform.OS === "web") window.localStorage.removeItem(key(userId));
  else if (FileSystem.documentDirectory) await FileSystem.deleteAsync(`${FileSystem.documentDirectory}${key(userId)}.json`, { idempotent: true });
}
