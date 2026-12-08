import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest, apiUploadFile } from "../lib/apiClient";
import { submitStayIdentity, uploadStayIdentityPhoto } from "./longStayIdentityApi";

vi.mock("../lib/apiClient", () => ({
  apiRequest: vi.fn(),
  apiUploadFile: vi.fn()
}));

const photo = { uri: "file:///sample.jpg", name: "sample.jpg", type: "image/jpeg" as const };
const upload = {
  secure_url: "https://res.cloudinary.com/demo/image/authenticated/v1/traveller-documents/long-stay-id/example.jpg",
  public_id: "traveller-documents/long-stay-id/example",
  resource_type: "image"
};

describe("Long-stay identity uploads", () => {
  beforeEach(() => vi.resetAllMocks());

  it("uses the authenticated Longstay folder and submits only storage references with the form", async () => {
    vi.mocked(apiUploadFile).mockResolvedValue(upload);
    const front = await uploadStayIdentityPhoto("test-token", photo);
    expect(apiUploadFile).toHaveBeenCalledWith(
      "/api/uploads/cloudinary/upload?folder=traveller-documents%2Flong-stay-id",
      { token: "test-token", file: photo, fields: { folder: "traveller-documents/long-stay-id" } }
    );
    expect(front).toEqual({ url: upload.secure_url, publicId: upload.public_id, resourceType: "image" });
    const body = {
      idType: "PASSPORT" as const, idCountry: "TZ", nationality: "TZ", idNumber: "TEST123",
      holderName: "Sample Traveller", dateOfBirth: "1999-01-01", expiresOn: "2030-01-01", front, back: null,
      selfie: { ...front, url: front.url.replace("example.jpg", "sample-selfie.jpg"), publicId: "traveller-documents/long-stay-id/sample-selfie" }
    };
    await submitStayIdentity("test-token", body);
    expect(apiRequest).toHaveBeenCalledWith("/api/customer/long-stay/identity", { method: "PUT", token: "test-token", body });
  });

  it.each([
    [{ status: 413 }, "Choose a photo that is 2 MB or smaller."],
    [{ status: 400, payload: { error: "invalid_file_type" } }, "Choose a JPG or PNG photo."],
    [{ status: 502, payload: { error: "cloudinary_upload_failed", message: "internal provider error" } }, "Private document storage is unavailable. Try again later."]
  ] as const)("shows a safe, actionable upload error for %j", async (failure, message) => {
    vi.mocked(apiUploadFile).mockRejectedValueOnce(failure);
    await expect(uploadStayIdentityPhoto("test-token", photo)).rejects.toThrow(message);
  });

  it.each([
    { ...upload, secure_url: upload.secure_url.replace("/authenticated/", "/upload/") },
    { ...upload, public_id: "uploads/example" }
  ])("rejects an upload response outside the private Longstay storage", async (response) => {
    vi.mocked(apiUploadFile).mockResolvedValue(response);
    await expect(uploadStayIdentityPhoto("test-token", photo)).rejects.toThrow("private photo upload");
    expect(apiRequest).not.toHaveBeenCalled();
  });
});
