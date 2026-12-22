/**
 * An operator's legal documents (registration, TIN, licences, ID or passport)
 * in Cloudinary. They are stored as private files and opened only through a
 * link signed for the person who asked, valid for a few minutes.
 *
 * Files saved before this rule are still stored as public ones. Both kinds open
 * through the same signed link; scripts/lock-operator-documents.mjs locks the
 * older ones.
 */
import { v2 as cloudinary } from "cloudinary";

const LINK_MINUTES = 15;
/** Tour advance and tour case files share the folder but belong to other records. */
const DOCUMENT_PATH = /^agent-documents\/(?!tour-)[\w./-]+$/i;

export type OperatorDocumentFile = { publicId: string; format: string; resourceType: "image" | "raw"; type: "upload" | "authenticated" };

function configured(): boolean {
  const cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
  const api_key = process.env.CLOUDINARY_API_KEY;
  const api_secret = process.env.CLOUDINARY_API_SECRET;
  if (!cloud_name || !api_key || !api_secret) return false;
  cloudinary.config({ cloud_name, api_key, api_secret });
  return true;
}

/** The stored file behind a document address, or null when it is not one of ours. */
export function operatorDocumentFile(url: unknown): OperatorDocumentFile | null {
  try {
    const parsed = new URL(String(url || ""));
    const cloud = process.env.CLOUDINARY_CLOUD_NAME;
    if (parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com" || !cloud) return null;
    const match = decodeURIComponent(parsed.pathname).match(/^\/([^/]+)\/(image|raw)\/(upload|authenticated)\/(?:s--[\w-]+--\/)?(?:v\d+\/)?(.+)$/);
    if (!match || match[1] !== cloud || match[4].includes("..") || !DOCUMENT_PATH.test(match[4])) return null;
    const dot = match[4].lastIndexOf(".");
    const format = dot > match[4].lastIndexOf("/") ? match[4].slice(dot + 1).toLowerCase() : "";
    const resourceType = match[2] as "image" | "raw";
    // A raw file keeps its extension in its name; an image or PDF does not.
    return { publicId: resourceType === "raw" || !format ? match[4] : match[4].slice(0, dot), format, resourceType, type: match[3] as "upload" | "authenticated" };
  } catch {
    return null;
  }
}

/** The address to give someone allowed to read the document. Other addresses pass through unchanged. */
export function readableOperatorDocumentUrl(url: string): string;
export function readableOperatorDocumentUrl(url: string | null | undefined): string | null | undefined;
export function readableOperatorDocumentUrl(url: string | null | undefined): string | null | undefined {
  const file = operatorDocumentFile(url);
  if (!file || !configured()) return url;
  return cloudinary.utils.private_download_url(file.publicId, file.format, {
    resource_type: file.resourceType,
    type: file.type,
    attachment: false,
    expires_at: Math.floor(Date.now() / 1000) + LINK_MINUTES * 60,
  });
}

/** `doc` with a readable link in place of its stored address. */
export function withReadableUrl<T extends { url?: string | null }>(doc: T): T {
  return doc?.url ? { ...doc, url: readableOperatorDocumentUrl(doc.url) } : doc;
}

/**
 * Makes a just uploaded document private and returns its new address. When the
 * storage cannot do it now, the upload is still kept and the old address is
 * returned, so the operator is never blocked; the lock script picks it up.
 */
export async function lockOperatorDocument(url: string): Promise<string> {
  const file = operatorDocumentFile(url);
  if (!file || file.type === "authenticated" || !configured()) return url;
  try {
    const moved = await cloudinary.uploader.rename(file.publicId, file.publicId, {
      resource_type: file.resourceType,
      type: "upload",
      to_type: "authenticated",
      overwrite: true,
      invalidate: true,
    } as any);
    const next = String((moved as any)?.secure_url || "");
    return operatorDocumentFile(next)?.type === "authenticated" ? next : url;
  } catch (error) {
    console.error("[operator documents] could not make an upload private", { reason: (error as any)?.message || "unknown" });
    return url;
  }
}
