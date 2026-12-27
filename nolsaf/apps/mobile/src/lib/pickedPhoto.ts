import type { DocumentPickerAsset } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";

export type PickedPhoto = { asset: DocumentPickerAsset; mime: "image/jpeg" | "image/png" };

/** The same limit as the API. */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

export function photoMime(asset: DocumentPickerAsset): PickedPhoto["mime"] | null {
  const mime = asset.mimeType || (/\.png$/i.test(asset.name) ? "image/png" : /\.jpe?g$/i.test(asset.name) ? "image/jpeg" : null);
  return mime === "image/png" || mime === "image/jpeg" ? mime : null;
}

/** Removes the picker's own cache copy. Never touches the person's photo. */
export function removePickerCopy(photo: PickedPhoto | undefined) {
  if (!photo || Platform.OS === "web") return;
  try {
    const prefix = `${Paths.cache.uri.replace(/\/$/, "")}/DocumentPicker/`;
    if (!photo.asset.uri.startsWith(prefix)) return;
    const relativeName = decodeURIComponent(photo.asset.uri.slice(prefix.length));
    if (!relativeName || relativeName === "." || relativeName === ".." || /[/\\]/.test(relativeName)) return;
    const file = new File(photo.asset.uri);
    if (file.exists) file.delete();
  } catch {
    // This only cleans up a temporary cache copy. It does not affect submission.
  }
}
