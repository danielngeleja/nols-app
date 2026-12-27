/**
 * Passkey confirmation of one specific action (a withdrawal, a release).
 *
 * The caller builds the challenge from fresh randomness plus a fingerprint of
 * exactly what is being approved, stores only its hash, and later checks the
 * browser's signed response here. Because the authenticator signs that
 * challenge, the signature covers that one action and nothing else.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@nolsaf/prisma";
import { generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import { getWebAuthnRp } from "./webauthnRp.js";

export const PASSKEY_CONFIRM_TIMEOUT_MS = 2 * 60_000;

function base64UrlToBuffer(input: string): Buffer {
  let normalized = String(input || "").replace(/-/g, "+").replace(/_/g, "/");
  while (normalized.length % 4) normalized += "=";
  return Buffer.from(normalized, "base64");
}

function normalizeCredentialId(input: unknown): string {
  return String(input || "").trim().replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/** Hash stored in place of the challenge itself. */
export function passkeyChallengeHash(challenge: string): string {
  return createHash("sha256").update(`passkey-confirm|${challenge}`).digest("hex");
}

export async function userPasskeyCount(userId: number): Promise<number> {
  return prisma.passkey.count({ where: { userId } });
}

/**
 * Request options whose challenge commits to `binding` (for example a
 * withdrawal fingerprint). Returns the options for the browser and the hash to
 * store; the challenge itself is never stored.
 */
export async function passkeyConfirmOptions(userId: number, binding: string) {
  const credentials = await prisma.passkey.findMany({ where: { userId }, select: { credentialId: true, transports: true } });
  if (!credentials.length) return null;
  const challengeBytes = createHash("sha256").update(randomBytes(32)).update(`|${binding}`).digest();
  const { rpID } = getWebAuthnRp();
  const publicKey = await generateAuthenticationOptions({
    timeout: PASSKEY_CONFIRM_TIMEOUT_MS,
    rpID,
    challenge: challengeBytes,
    userVerification: "required",
    allowCredentials: credentials.map((credential) => ({
      id: credential.credentialId,
      type: "public-key" as const,
      transports: Array.isArray(credential.transports) ? (credential.transports as any) : undefined,
    })),
  } as any);
  return { publicKey, challengeHash: passkeyChallengeHash(publicKey.challenge) };
}

/**
 * True only when the response signs the stored challenge, with user
 * verification, using one of this user's own passkeys. Never throws.
 */
export async function verifyPasskeyConfirmation(userId: number, storedChallengeHash: string, response: unknown): Promise<boolean> {
  try {
    const r = response as any;
    const clientData = JSON.parse(base64UrlToBuffer(r?.response?.clientDataJSON).toString("utf8"));
    const challenge = typeof clientData?.challenge === "string" ? clientData.challenge : "";
    if (!challenge) return false;
    const presented = Buffer.from(passkeyChallengeHash(challenge), "hex");
    const stored = Buffer.from(String(storedChallengeHash || ""), "hex");
    if (presented.length !== stored.length || !timingSafeEqual(presented, stored)) return false;

    const credentialId = normalizeCredentialId(r?.id || r?.rawId);
    const passkey = credentialId ? await prisma.passkey.findFirst({ where: { userId, credentialId } }) : null;
    if (!passkey) return false;

    const { rpID, expectedOrigins } = getWebAuthnRp();
    const verification = await verifyAuthenticationResponse({
      response: r,
      expectedChallenge: challenge,
      expectedOrigin: expectedOrigins,
      expectedRPID: rpID,
      credential: {
        id: passkey.credentialId,
        publicKey: Uint8Array.from(base64UrlToBuffer(passkey.publicKey)),
        counter: passkey.signCount,
      },
      requireUserVerification: true,
    } as any);
    if (!verification.verified) return false;
    const counter = verification.authenticationInfo?.newCounter;
    if (typeof counter === "number") {
      await prisma.passkey.update({ where: { credentialId: passkey.credentialId }, data: { signCount: counter } });
    }
    return true;
  } catch {
    return false;
  }
}
