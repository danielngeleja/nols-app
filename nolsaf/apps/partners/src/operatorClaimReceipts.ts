import { apiUploadFile } from "@nolsaf/native-ui";
import { requireOptionalNativeModule } from "expo-modules-core";
import type { DocumentPickerResult } from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import { hostedReceipt } from "./operatorPayouts";
export async function pickOperatorReceipt(token: string, purpose: "tour-advances" | "tour-cases" = "tour-advances") {
  const picker = requireOptionalNativeModule<{ getDocumentAsync: (options: unknown) => Promise<DocumentPickerResult> }>("ExpoDocumentPicker");
  if (!picker) throw new Error("Receipt uploads require the latest app build. Update the app before attaching evidence.");
  const result = await picker.getDocumentAsync({ type: ["application/pdf", "image/jpeg", "image/png"], copyToCacheDirectory: true, multiple: false });
  if (result.canceled) return null;
  const asset = result.assets?.[0];
  if (!asset?.uri || !["application/pdf", "image/jpeg", "image/png"].includes(asset.mimeType || "")) throw new Error("Choose a PDF, JPG or PNG supplier receipt.");
  let size = asset.size;
  if (size == null) { const info = await FileSystem.getInfoAsync(asset.uri); if (info.exists && "size" in info) size = info.size; }
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0 || size > 5 * 1024 * 1024) throw new Error("Receipts must be 5 MB or smaller.");
  const folder = `agent-documents/${purpose}`;
  const uploaded = await apiUploadFile<{ secure_url?: string }>(`/api/uploads/cloudinary/upload?folder=${encodeURIComponent(folder)}`, { token, file: { uri: asset.uri, name: asset.name, type: asset.mimeType }, fields: { folder } });
  if (!uploaded?.secure_url || !hostedReceipt(uploaded.secure_url)) throw new Error("The receipt upload was not confirmed. Please try again.");
  return { url: uploaded.secure_url, name: asset.name };
}
