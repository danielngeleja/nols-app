import { apiRequest, apiUploadFile, type ApiError } from "../lib/apiClient";
import type { StayIdentity } from "./longStayApi";

const privateFolder = "traveller-documents/long-stay-id";
const identityPath = "/api/customer/long-stay/identity";

export type StayDocumentType = "NATIONAL_ID" | "PASSPORT" | "RES_PERMIT";
export type IdentityPhoto = { url: string; publicId: string; resourceType: "image" };

export type StayIdentitySubmission = {
  idType: StayDocumentType;
  idCountry: string | null;
  nationality: string | null;
  idNumber: string;
  holderName: string;
  dateOfBirth: string;
  expiresOn: string;
  front: IdentityPhoto;
  back: IdentityPhoto | null;
  selfie: IdentityPhoto;
};

export async function uploadStayIdentityPhoto(
  token: string,
  file: { uri: string; name: string; type: "image/jpeg" | "image/png"; file?: Blob | null }
): Promise<IdentityPhoto> {
  const uploaded = await apiUploadFile<{ secure_url?: string; public_id?: string; resource_type?: string }>(
    `/api/uploads/cloudinary/upload?folder=${encodeURIComponent(privateFolder)}`,
    { token, file, fields: { folder: privateFolder } }
  ).catch((failure: ApiError) => {
    const code = (failure.payload as { error?: string } | undefined)?.error;
    if (failure.status === 413) throw new Error("Choose a photo that is 2 MB or smaller.");
    if (code === "invalid_file_type") throw new Error("Choose a JPG or PNG photo.");
    if (failure.status === 429) throw new Error("Too many upload attempts. Wait a moment and try again.");
    if (code === "cloudinary_not_configured" || code === "cloudinary_upload_failed") {
      throw new Error("Private document storage is unavailable. Try again later.");
    }
    if (failure.status === 0) throw new Error("Could not connect to NoLSAF to upload this photo. Check your connection and try again.");
    throw new Error("NoLSAF could not upload this photo. Try again.");
  });
  const url = uploaded.secure_url;
  const id = uploaded.public_id;
  if (!url || !id?.startsWith(`${privateFolder}/`) || uploaded.resource_type !== "image") {
    throw new Error("NoLSAF could not verify the private photo upload.");
  }
  const asset = new URL(url);
  if (asset.protocol !== "https:" || !asset.pathname.includes("/image/authenticated/")) {
    throw new Error("NoLSAF could not verify the private photo upload.");
  }
  return { url, publicId: id, resourceType: "image" };
}

export function submitStayIdentity(token: string, body: StayIdentitySubmission) {
  return apiRequest<StayIdentity>(identityPath, { method: "PUT", token, body });
}
