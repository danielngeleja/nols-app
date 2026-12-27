/**
 * Browser side of confirming one action with a passkey (a withdrawal, a batch
 * release). The server's options carry a challenge bound to that action; this
 * asks the device to sign it and returns the response in the JSON shape the
 * API verifies. Call it from a click handler: Safari only shows the passkey
 * prompt during a user gesture.
 */

function b64urlToBytes(value: string): Uint8Array<ArrayBuffer> {
  let normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  while (normalized.length % 4) normalized += "=";
  const binary = atob(normalized);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function bytesToB64url(value: ArrayBuffer): string {
  const bytes = new Uint8Array(value);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export type PasskeyAssertionJSON = {
  id: string;
  rawId: string;
  type: "public-key";
  response: { authenticatorData: string; clientDataJSON: string; signature: string; userHandle: string | null };
  clientExtensionResults: Record<string, unknown>;
};

export async function signWithPasskey(publicKey: any): Promise<PasskeyAssertionJSON> {
  if (typeof window === "undefined" || typeof PublicKeyCredential === "undefined" || !navigator.credentials) {
    throw new Error("Passkeys are not supported in this browser. Use a recent Chrome, Edge or Safari.");
  }
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: b64urlToBytes(publicKey.challenge),
      rpId: publicKey.rpId,
      timeout: publicKey.timeout ?? 120_000,
      userVerification: "required",
      allowCredentials: (publicKey.allowCredentials || []).map((item: { id: string; type: PublicKeyCredentialType; transports?: AuthenticatorTransport[] }) => ({
        ...item,
        id: b64urlToBytes(item.id),
      })),
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error("No passkey response was returned.");
  const assertion = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id,
    rawId: bytesToB64url(credential.rawId),
    type: "public-key",
    response: {
      authenticatorData: bytesToB64url(assertion.authenticatorData),
      clientDataJSON: bytesToB64url(assertion.clientDataJSON),
      signature: bytesToB64url(assertion.signature),
      userHandle: assertion.userHandle ? bytesToB64url(assertion.userHandle) : null,
    },
    clientExtensionResults: credential.getClientExtensionResults() as Record<string, unknown>,
  };
}

/** A friendly message for the browser's own passkey errors, or null for anything else. */
export function passkeyErrorMessage(cause: any): string | null {
  if (cause?.name === "NotAllowedError") return "Passkey confirmation was cancelled, or no matching passkey is on this device.";
  if (cause?.name === "SecurityError") return "Passkeys need HTTPS on the NoLSAF domain.";
  if (cause?.name === "InvalidStateError") return "This passkey cannot be used here. Try another device.";
  return null;
}
