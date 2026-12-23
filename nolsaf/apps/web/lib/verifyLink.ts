const NOLSAF_HOSTS = new Set(["nolsaf.com", "www.nolsaf.com"]);

/**
 * Turns a pasted or typed NoLSAF check link into a path on this site, or null.
 * Accepts it with or without "https://" and "www.". Only the path is returned,
 * so the visitor always stays on the site they are already on.
 */
export function verifyPathFrom(input: string, currentOrigin: string): string | null {
  const text = input.trim();
  if (!text) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) || text.startsWith("/") ? text : `https://${text}`, currentOrigin);
    if (url.origin !== currentOrigin && !NOLSAF_HOSTS.has(url.hostname)) return null;
    if (url.pathname !== "/verify" && !url.pathname.startsWith("/verify/")) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}
