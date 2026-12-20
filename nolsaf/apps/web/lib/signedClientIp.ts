// Tells the API who the visitor really is.
//
// Every browser API call reaches the API through this site's rewrite, so the
// API's direct caller is always the hosting edge, and the forwarding chain it
// sees depends on how many proxies sit in between. Here, at the edge, the
// visitor's address is known for certain: Vercel sets x-real-ip and
// x-forwarded-for itself and drops whatever the browser sent.
//
// The address travels with an HMAC over "<seconds>.<ip>" keyed by
// INTERNAL_PROXY_SECRET. The API accepts it only when the signature matches
// and is recent, so a visitor cannot choose their own address and a leaked
// header cannot be replayed for long. The secret never leaves the server.

export const CLIENT_IP_HEADER = "x-nolsaf-client-ip";
export const CLIENT_IP_TS_HEADER = "x-nolsaf-client-ip-ts";
export const CLIENT_IP_SIG_HEADER = "x-nolsaf-client-ip-sig";
const OWN_HEADERS = [CLIENT_IP_HEADER, CLIENT_IP_TS_HEADER, CLIENT_IP_SIG_HEADER];

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-f:.]{2,45}$/i;

export function isPlainIp(value: string): boolean {
  return IPV4.test(value) || (value.includes(":") && IPV6.test(value));
}

/** The visitor's address as the hosting edge reports it, or null. */
export function edgeClientIp(headers: Headers): string | null {
  const candidate = (headers.get("x-real-ip") || headers.get("x-forwarded-for")?.split(",")[0] || "").trim();
  return candidate && isPlainIp(candidate) ? candidate : null;
}

let cachedKey: { secret: string; key: Promise<CryptoKey> } | null = null;
function hmacKey(secret: string): Promise<CryptoKey> {
  if (cachedKey?.secret !== secret) {
    const key = crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    cachedKey = { secret, key };
  }
  return cachedKey.key;
}

export async function signClientIp(ip: string, seconds: number, secret: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(secret), new TextEncoder().encode(`${seconds}.${ip}`));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Request headers for the API rewrite: anything the browser sent under these
 * names is dropped, and a signed address is added only on the hosting edge
 * with the secret set. Anywhere else the API keeps its own reading.
 */
export async function withSignedClientIp(
  incoming: Headers,
  env: { secret?: string; onEdge: boolean },
  nowMs: number = Date.now(),
): Promise<Headers> {
  const headers = new Headers(incoming);
  for (const name of OWN_HEADERS) headers.delete(name);
  // Rotation is written "new,old"; sign with the newest.
  const secret = String(env.secret || "").split(",")[0]?.trim() || "";
  const ip = env.onEdge ? edgeClientIp(incoming) : null;
  if (!secret || !ip) return headers;
  const seconds = Math.floor(nowMs / 1000);
  headers.set(CLIENT_IP_HEADER, ip);
  headers.set(CLIENT_IP_TS_HEADER, String(seconds));
  headers.set(CLIENT_IP_SIG_HEADER, await signClientIp(ip, seconds, secret));
  return headers;
}
