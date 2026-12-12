import { v2 as cloudinary } from "cloudinary";
import { travellerRevision, tripDocumentRevision } from "./tourDocumentReview.js";
cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
type Target = { scope: "booking" | "traveller"; documentId?: string; memberId?: string; documentIndex?: number; expectedRevision?: string; page: number };
const failure = (status: number, message: string) => Object.assign(new Error(message), { status });
export function cloudinaryBookingAsset(raw: string, cloudName: string) {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com" || url.username || url.password) return null;
  const parts = decodeURIComponent(url.pathname).split("/").filter(Boolean);
  if (!cloudName || parts.shift() !== cloudName) throw failure(400, "Document storage does not match this service.");
  const resourceType = parts.shift(), delivery = parts.shift();
  if (!["image", "raw"].includes(resourceType || "") || !["authenticated", "private", "upload"].includes(delivery || "")) throw failure(400, "This document location is not supported.");
  if (/^s--/.test(parts[0] || "")) parts.shift();
  if (/^v\d+$/.test(parts[0] || "")) parts.shift();
  let publicId = parts.join("/");
  if (resourceType === "image") publicId = publicId.replace(/\.[a-z0-9]+$/i, "");
  if (!/^(traveller-documents|agent-traveller-documents)\/[a-zA-Z0-9_./-]+$/.test(publicId) || publicId.includes("..")) throw failure(400, "This file is outside the trip-document storage area.");
  return { publicId, resourceType: resourceType!, delivery: delivery! };
}
/** Resolve from the operator's own booking before issuing any file access. */
export async function loadTourDocumentPreview(db: any, agentId: number, bookingId: number, target: Target) {
  const booking = await db.tourBooking.findFirst({ where: { id: bookingId, operatorAgentId: agentId, OR: [{ paymentStatus: "PAID" }, { paidAt: { not: null } }] }, select: { id: true, customerId: true, metadata: true } });
  if (!booking) throw failure(404, "Booking not found.");
  const md = booking.metadata || {};
  let doc: any, revision: string;
  if (target.scope === "booking") {
    doc = (Array.isArray(md.travellerDocuments) ? md.travellerDocuments : []).find((item: any) => item.id === target.documentId);
    if (!doc) throw failure(404, "Document not found in this booking.");
    revision = tripDocumentRevision(doc);
  } else {
    const member = (Array.isArray(md.groupMembers) ? md.groupMembers : []).find((item: any) => item.id === target.memberId);
    if (!member) throw failure(404, "Traveller not found in this booking.");
    revision = travellerRevision(member);
    const docs = Array.isArray(member.documents) && member.documents.length ? member.documents : member.documentUrl ? [{ id: "legacy-doc", url: member.documentUrl, fileName: member.documentFileName, type: member.documentType }] : [];
    doc = target.documentIndex != null ? docs[target.documentIndex] : docs.find((item: any) => item.id === target.documentId);
    if (!doc) throw failure(404, "Document not found for this traveller.");
  }
  if (target.expectedRevision && target.expectedRevision !== revision) throw failure(409, "The traveller submitted a newer file. Reload the record before reviewing it.");
  let url: URL;
  try { url = new URL(doc.url); } catch { throw failure(400, "This document has no viewing link."); }
  if (url.protocol !== "https:" || url.username || url.password) throw failure(400, "This document has no secure viewing link.");
  const asset = cloudinaryBookingAsset(url.toString(), process.env.CLOUDINARY_CLOUD_NAME || "");
  if (!asset) {
    const image = /\.(jpe?g|png|webp)(?:\?|$)/i.test(doc.fileName || url.pathname);
    return { originalUrl: url.toString(), previewUrl: image ? url.toString() : null, pageCount: image ? 1 : null, page: target.page, format: image ? "image" : "file", fileName: doc.fileName || doc.label || "Trip document", revisionToken: revision };
  }
  const resource = await cloudinary.api.resource(asset.publicId, { resource_type: asset.resourceType, type: asset.delivery, context: true, pages: true });
  if (asset.delivery !== "upload") {
    const owner = String((resource.context as any)?.custom?.uploadedByUserId || "");
    if (owner && owner !== String(booking.customerId)) throw failure(403, "This private file was uploaded for another traveller account.");
    const ownedRecord = owner === String(booking.customerId) ? true : await db.userDocument.findFirst({ where: { userId: booking.customerId, url: doc.url }, select: { id: true } });
    if (!ownedRecord) throw failure(403, "The file's upload ownership could not be verified. Ask the traveller to upload it again for this booking.");
  }
  const pdf = resource.format === "pdf", pageCount = pdf ? Number.isSafeInteger(resource.pages) && resource.pages > 0 ? resource.pages : null : 1;
  if (pageCount != null && target.page > pageCount) throw failure(400, "This page is outside the document.");
  const options = { secure: true, sign_url: asset.delivery !== "upload", type: asset.delivery, resource_type: asset.resourceType };
  const originalUrl = cloudinary.url(asset.publicId, { ...options, ...(asset.resourceType === "image" && resource.format ? { format: resource.format } : {}) });
  const previewUrl = asset.resourceType === "image" ? cloudinary.url(asset.publicId, { ...options, ...(pdf ? { page: target.page, format: "jpg", quality: "auto:good" } : { format: resource.format }) }) : null;
  return { originalUrl, previewUrl, pageCount, page: target.page, format: resource.format || "file", fileName: doc.fileName || doc.label || "Trip document", revisionToken: revision };
}
