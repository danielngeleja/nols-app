/** Adding a passkey in the browser: one place for the owner, guest and admin security pages. */

export const PASSKEYS_API = "/api/account/security/passkeys"

const b64urlToBytes = (value: string): Uint8Array | null => {
  try {
    let s = String(value || "").trim()
    if (!s) return null
    s = s.replace(/-/g, "+").replace(/_/g, "/")
    s += "=".repeat((4 - (s.length % 4)) % 4)
    const bin = atob(s)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}
const utf8 = (text: string) => new TextEncoder().encode(String(text))
const toB64url = (buf: ArrayBuffer) => {
  const bytes = new Uint8Array(buf)
  let str = ""
  for (let i = 0; i < bytes.byteLength; i++) str += String.fromCharCode(bytes[i])
  return btoa(str).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")
}

/** Why passkeys cannot work in this browser right now, in plain words. Empty when they can. */
export function passkeyBlocked(): string {
  if (typeof window === "undefined") return ""
  const host = window.location.hostname
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1"
  if (typeof PublicKeyCredential === "undefined") return "This browser does not support passkeys. Try Chrome, Edge or Safari on a phone or computer that supports them."
  if (!window.isSecureContext && !local) return "Passkeys only work on a secure (https) page."
  try {
    if (window.top !== window.self) return "Passkeys are blocked inside embedded pages. Open this page directly in your browser."
  } catch {
    return "Passkeys are blocked inside embedded pages. Open this page directly in your browser."
  }
  if (/(FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|WhatsApp)/i.test(navigator.userAgent || "")) return "Passkeys are often blocked inside app browsers such as WhatsApp, Facebook or Instagram. Open this page in Chrome or Safari."
  if (!navigator?.credentials?.create) return "This browser cannot create passkeys. Update it and try again."
  return ""
}

function rpMismatch(rpId: unknown): string | null {
  const rp = String(rpId || "").trim().toLowerCase()
  const host = window.location.hostname.toLowerCase()
  if (!rp || !host || host === rp || host.endsWith(`.${rp}`)) return null
  return `Passkeys are set up for ${rp}, but this page is open on ${host}. Open ${window.location.href.replace(window.location.host, rp)} instead.`
}

function webAuthnMessage(e: any): string {
  const name = String(e?.name || "")
  if (name === "NotAllowedError") return "The passkey prompt was cancelled or timed out. Try again and approve it on your device."
  if (name === "SecurityError") return "Your browser blocked the passkey for security reasons. Make sure you are on the real NoLSAF site over https."
  if (name === "InvalidStateError") return "This device already has a passkey for your account. Remove the old one first if you want to replace it."
  if (name === "NotSupportedError") return "This device does not support the kind of passkey we need. Try another device or browser."
  return String(e?.message || "") || "The passkey could not be added. Please try again."
}

/** Words already written for the person, shown as they are. */
class Said extends Error {}
export type SavedPasskey = { id: string; name: string; createdAt?: string }

/** Asks the device for a new passkey and saves it. Fails with a sentence to show. */
export async function addPasskey(): Promise<{ item: SavedPasskey; signInRequired: boolean }> {
  const reason = passkeyBlocked()
  if (reason) throw new Error(reason)
  try {
    const optRes = await fetch(PASSKEYS_API, { method: "POST", credentials: "include" })
    if (!optRes.ok) {
      const b = await optRes.json().catch(() => null)
      throw new Said(b?.error || `The passkey could not be started (status ${optRes.status}).`)
    }
    const publicKey = (await optRes.json()).publicKey as any
    const mismatch = rpMismatch(publicKey?.rp?.id || publicKey?.rpId)
    if (mismatch) throw new Said(mismatch)
    if (typeof publicKey.challenge === "string") {
      const decoded = b64urlToBytes(publicKey.challenge)
      if (!decoded) throw new Error("The sign-in server sent an invalid challenge.")
      publicKey.challenge = decoded
    }
    // The user id is an opaque string; the browser wants its UTF-8 bytes.
    if (publicKey.user && typeof publicKey.user.id === "string") publicKey.user.id = utf8(publicKey.user.id)
    if (Array.isArray(publicKey.excludeCredentials)) {
      publicKey.excludeCredentials = publicKey.excludeCredentials.map((c: any) => (c && typeof c.id === "string" ? { ...c, id: b64urlToBytes(c.id) ?? utf8(c.id) } : c))
    }

    const cred: any = await navigator.credentials.create({ publicKey })
    if (!cred) throw new Said("The passkey prompt was cancelled.")

    const rawId = toB64url(cred.rawId)
    const verifyRes = await fetch(`${PASSKEYS_API}/verify`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: typeof cred.id === "string" && cred.id ? cred.id : rawId,
        rawId,
        type: typeof cred.type === "string" && cred.type ? cred.type : "public-key",
        response: {
          attestationObject: toB64url(cred.response.attestationObject),
          clientDataJSON: toB64url(cred.response.clientDataJSON),
          transports: typeof cred.response.getTransports === "function" ? cred.response.getTransports() : undefined,
        },
        clientExtensionResults: typeof cred.getClientExtensionResults === "function" ? cred.getClientExtensionResults() : {},
        name: "My device",
      }),
    })
    if (!verifyRes.ok) {
      const b = await verifyRes.json().catch(() => null)
      if (b?.message) throw new Said(b.message)
      const extra = b?.details
      throw new Said((b?.error || `The passkey could not be saved (status ${verifyRes.status}).`) + (extra ? ` ${extra}` : ""))
    }
    const saved = await verifyRes.json().catch(() => null)
    if (!saved?.ok || !saved.item) throw new Said("The passkey could not be saved. Please try again.")
    return { item: saved.item as SavedPasskey, signInRequired: Boolean(saved.signInRequired) }
  } catch (e) {
    if (e instanceof Said) throw e
    console.error("Passkey registration error:", e)
    throw new Error(webAuthnMessage(e))
  }
}
