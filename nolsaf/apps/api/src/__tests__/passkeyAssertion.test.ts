import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn(),
  verify: vi.fn(),
}));

vi.mock("@nolsaf/prisma", () => ({
  prisma: { passkey: { findMany: m.findMany, findFirst: m.findFirst, update: m.update, count: vi.fn() } },
}));
vi.mock("../lib/webauthnRp.js", () => ({ getWebAuthnRp: () => ({ rpID: "nolsaf.test", expectedOrigins: ["https://nolsaf.test"] }) }));
vi.mock("@simplewebauthn/server", () => ({
  generateAuthenticationOptions: vi.fn(async (opts: any) => ({
    challenge: Buffer.from(opts.challenge).toString("base64url"),
    allowCredentials: opts.allowCredentials,
    rpId: opts.rpID,
    userVerification: opts.userVerification,
  })),
  verifyAuthenticationResponse: m.verify,
}));

import { passkeyChallengeHash, passkeyConfirmOptions, verifyPasskeyConfirmation } from "../lib/passkeyAssertion";

function signed(challenge: string, id = "cred-1") {
  const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge })).toString("base64url");
  return { id, rawId: id, type: "public-key", response: { clientDataJSON, authenticatorData: "a", signature: "s" } };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.findMany.mockResolvedValue([{ credentialId: "cred-1", transports: ["internal"] }]);
  m.findFirst.mockResolvedValue({ credentialId: "cred-1", publicKey: "AAAA", signCount: 2 });
  m.verify.mockResolvedValue({ verified: true, authenticationInfo: { newCounter: 3 } });
});

describe("passkey confirmation of one action", () => {
  it("returns nothing for a user without a passkey", async () => {
    m.findMany.mockResolvedValue([]);
    await expect(passkeyConfirmOptions(5, "wd_x|fingerprint")).resolves.toBeNull();
  });

  it("issues a fresh challenge every time, requires user verification, and stores only its hash", async () => {
    const a = await passkeyConfirmOptions(5, "wd_x|fingerprint");
    const b = await passkeyConfirmOptions(5, "wd_x|fingerprint");
    expect(a!.publicKey.challenge).not.toBe(b!.publicKey.challenge);
    expect(a!.publicKey.userVerification).toBe("required");
    expect(a!.challengeHash).toBe(passkeyChallengeHash(a!.publicKey.challenge));
    expect(a!.challengeHash).not.toContain(a!.publicKey.challenge);
  });

  it("verifies a signature over the stored challenge with the user's own passkey", async () => {
    const options = await passkeyConfirmOptions(5, "wd_x|fingerprint");
    await expect(verifyPasskeyConfirmation(5, options!.challengeHash, signed(options!.publicKey.challenge))).resolves.toBe(true);
    expect(m.findFirst).toHaveBeenCalledWith({ where: { userId: 5, credentialId: "cred-1" } });
    expect(m.verify).toHaveBeenCalledWith(expect.objectContaining({ requireUserVerification: true, expectedChallenge: options!.publicKey.challenge }));
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ data: { signCount: 3 } }));
  });

  it("refuses a signature over any other challenge, before checking the signature", async () => {
    const options = await passkeyConfirmOptions(5, "wd_x|fingerprint");
    await expect(verifyPasskeyConfirmation(5, options!.challengeHash, signed("another-withdrawal"))).resolves.toBe(false);
    expect(m.verify).not.toHaveBeenCalled();
  });

  it("refuses another user's passkey and a bad signature", async () => {
    const options = await passkeyConfirmOptions(5, "wd_x|fingerprint");
    m.findFirst.mockResolvedValueOnce(null);
    await expect(verifyPasskeyConfirmation(5, options!.challengeHash, signed(options!.publicKey.challenge))).resolves.toBe(false);
    m.verify.mockResolvedValueOnce({ verified: false });
    await expect(verifyPasskeyConfirmation(5, options!.challengeHash, signed(options!.publicKey.challenge))).resolves.toBe(false);
    m.verify.mockRejectedValueOnce(new Error("bad origin"));
    await expect(verifyPasskeyConfirmation(5, options!.challengeHash, signed(options!.publicKey.challenge))).resolves.toBe(false);
  });

  it("refuses malformed responses without throwing", async () => {
    await expect(verifyPasskeyConfirmation(5, "abc", { response: { clientDataJSON: "not-json" } })).resolves.toBe(false);
    await expect(verifyPasskeyConfirmation(5, "abc", null)).resolves.toBe(false);
  });
});
