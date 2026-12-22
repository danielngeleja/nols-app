import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rename: vi.fn() }));
vi.mock("cloudinary", async (original) => {
  const real: any = await original();
  return { ...real, v2: { ...real.v2, config: real.v2.config, utils: real.v2.utils, uploader: { rename: h.rename } } };
});
import { lockOperatorDocument, operatorDocumentFile, readableOperatorDocumentUrl, withReadableUrl } from "./operatorDocumentFiles.js";

const base = "https://res.cloudinary.com/demo/image";
const open = `${base}/upload/v12/agent-documents/tin_number/abc.pdf`;
const locked = `${base}/authenticated/s--Ab_-12--/v13/agent-documents/tin_number/abc.pdf`;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "demo");
  vi.stubEnv("CLOUDINARY_API_KEY", "key");
  vi.stubEnv("CLOUDINARY_API_SECRET", "secret");
});

describe("operator document files", () => {
  it("recognises only operator documents in our own storage", () => {
    expect(operatorDocumentFile(open)).toEqual({ publicId: "agent-documents/tin_number/abc", format: "pdf", resourceType: "image", type: "upload" });
    expect(operatorDocumentFile(locked)).toMatchObject({ publicId: "agent-documents/tin_number/abc", type: "authenticated" });
    for (const other of [open.replace("demo", "other"), `${base}/upload/v1/agent-operator/logo/a.jpg`, `${base}/upload/v1/agent-documents/tour-cases/a.pdf`, `${base}/upload/v1/agent-documents/../x.pdf`, "https://evil.example/agent-documents/a.pdf", "", null]) {
      expect(operatorDocumentFile(other), String(other)).toBeNull();
    }
  });

  it("opens both kinds through a signed link that ends within 15 minutes", () => {
    for (const [url, type] of [[open, "upload"], [locked, "authenticated"]]) {
      const link = new URL(readableOperatorDocumentUrl(url));
      expect(link.hostname).toBe("api.cloudinary.com");
      expect(link.searchParams.get("type")).toBe(type);
      expect(link.searchParams.get("signature")).toBeTruthy();
      const left = Number(link.searchParams.get("expires_at")) - Date.now() / 1000;
      expect(left).toBeGreaterThan(800);
      expect(left).toBeLessThanOrEqual(900);
      expect(link.href).not.toContain("secret");
    }
    expect(withReadableUrl({ url: null })).toEqual({ url: null });
    expect(readableOperatorDocumentUrl("https://files.example/a.pdf")).toBe("https://files.example/a.pdf");
  });

  it("locks a new upload, and never loses it when the storage fails", async () => {
    h.rename.mockResolvedValueOnce({ secure_url: locked });
    expect(await lockOperatorDocument(open)).toBe(locked);
    expect(h.rename).toHaveBeenCalledWith("agent-documents/tin_number/abc", "agent-documents/tin_number/abc", expect.objectContaining({ type: "upload", to_type: "authenticated", invalidate: true }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    h.rename.mockRejectedValueOnce(new Error("down"));
    expect(await lockOperatorDocument(open)).toBe(open);
    expect(await lockOperatorDocument(locked)).toBe(locked);
    expect(h.rename).toHaveBeenCalledTimes(2);
  });
});
