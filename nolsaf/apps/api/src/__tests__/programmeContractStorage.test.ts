import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());
vi.mock("@aws-sdk/client-s3", () => ({ S3Client: class { send = send; }, PutObjectCommand: class { constructor(public input: any) {} }, GetObjectCommand: class {} }));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: vi.fn() }));
import { storeProgrammeContract } from "../lib/salesContractStorage";

const file = { programmeKey: "ep_1", sha256: "a".repeat(64), pdf: Buffer.from("%PDF-1") };
const refused = (name: string) => send.mockRejectedValueOnce(Object.assign(new Error("no"), { name }));
beforeEach(() => { vi.stubEnv("S3_BUCKET", "store"); vi.stubEnv("SALES_CONTRACT_S3_BUCKET", ""); vi.stubEnv("AWS_S3_BUCKET", ""); vi.spyOn(console, "warn").mockImplementation(() => undefined); vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); send.mockReset(); });

describe("keeping a sponsor's contract", () => {
  it("gives the private address when it is kept", async () => {
    send.mockResolvedValueOnce({});
    expect(await storeProgrammeContract(file)).toBe(`s3://store/private/programme-contracts/ep_1/${file.sha256}.pdf`);
  });
  it("goes on without the file on a developer's computer with a dead key", async () => {
    vi.stubEnv("NODE_ENV", "development"); refused("InvalidAccessKeyId");
    expect(await storeProgrammeContract(file)).toBeNull();
  });
  it("never goes on without the file in production", async () => {
    vi.stubEnv("NODE_ENV", "production"); refused("InvalidAccessKeyId");
    await expect(storeProgrammeContract(file)).rejects.toMatchObject({ refusal: { status: 503 } });
  });
  it("does not take a network failure for a missing store", async () => {
    vi.stubEnv("NODE_ENV", "development"); refused("TimeoutError");
    await expect(storeProgrammeContract(file)).rejects.toMatchObject({ refusal: { status: 503 } });
  });
});
