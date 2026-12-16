import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ resource: vi.fn(), url: vi.fn() }));
vi.mock("cloudinary", () => ({ v2: { config: vi.fn(), api: { resource: h.resource }, url: h.url } }));
import { cloudinaryBookingAsset, loadTourDocumentPreview } from "./tourDocumentPreview.js";
import { tripDocumentRevision } from "./tourDocumentReview.js";
const document = { id: "doc-1", url: "https://res.cloudinary.com/test-cloud/image/authenticated/v12/traveller-documents/passport.pdf", uploadedAt: "2026-12-12T08:00:00Z", fileName: "passport.pdf", revision: 1 };
function db() { return { tourBooking: { findFirst: vi.fn().mockResolvedValue({ id: 9, customerId: 4, metadata: { travellerDocuments: [document] } }) }, userDocument: { findFirst: vi.fn().mockResolvedValue(null) } }; }
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("CLOUDINARY_CLOUD_NAME", "test-cloud"); h.resource.mockResolvedValue({ format: "pdf", pages: 3, context: { custom: { uploadedByUserId: "4" } } }); h.url.mockImplementation((_id, opts) => `https://res.cloudinary.com/test-cloud/signed/${opts.page || "original"}.${opts.format || "pdf"}`); });
it("issues protected PDF page previews only after resolving the operator's own booking", async () => {
  const database = db(); const result = await loadTourDocumentPreview(database, 3, 9, { scope: "booking", documentId: "doc-1", expectedRevision: tripDocumentRevision(document), page: 2 });
  expect(database.tourBooking.findFirst.mock.calls[0][0].where).toMatchObject({ id: 9, operatorAgentId: 3 }); expect(result.pageCount).toBe(3); expect(result.previewUrl).toContain("2.jpg"); expect(h.url).toHaveBeenLastCalledWith("traveller-documents/passport", expect.objectContaining({ type: "authenticated", sign_url: true, page: 2, format: "jpg" }));
});
it("rejects another booking, a stale file token and invalid page numbers before delivery", async () => {
  const missing = db(); missing.tourBooking.findFirst.mockResolvedValue(null); await expect(loadTourDocumentPreview(missing, 3, 9, { scope: "booking", documentId: "doc-1", page: 1 })).rejects.toMatchObject({ status: 404 });
  await expect(loadTourDocumentPreview(db(), 3, 9, { scope: "booking", documentId: "doc-1", expectedRevision: "old", page: 1 })).rejects.toMatchObject({ status: 409 }); expect(h.resource).not.toHaveBeenCalled();
  await expect(loadTourDocumentPreview(db(), 3, 9, { scope: "booking", documentId: "doc-1", page: 4 })).rejects.toMatchObject({ status: 400 }); expect(h.url).not.toHaveBeenCalled();
});
it("never signs a private upload owned by another customer, even if copied into account documents", async () => {
  h.resource.mockResolvedValue({ format: "pdf", pages: 1, context: { custom: { uploadedByUserId: "99" } } });
  const database = db(); database.userDocument.findFirst.mockResolvedValue({ id: 1 } as any);
  await expect(loadTourDocumentPreview(database, 3, 9, { scope: "booking", documentId: "doc-1", page: 1 })).rejects.toMatchObject({ status: 403 }); expect(h.url).not.toHaveBeenCalled();
});
it("does not invent PDF page counts and refuses unsupported storage paths", async () => {
  h.resource.mockResolvedValue({ format: "pdf", context: { custom: { uploadedByUserId: "4" } } });
  expect((await loadTourDocumentPreview(db(), 3, 9, { scope: "booking", documentId: "doc-1", page: 1 })).pageCount).toBeNull();
  expect(() => cloudinaryBookingAsset("https://res.cloudinary.com/test-cloud/image/authenticated/v1/other-area/id.pdf", "test-cloud")).toThrow(/outside/);
});
