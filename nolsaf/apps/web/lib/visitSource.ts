/** Which channel a shared partner link was opened from; the link says it first, then the page the visitor left. */
const CHANNELS = ["instagram", "facebook", "whatsapp", "tiktok", "website", "search", "copy", "qr", "other"];

export function visitSource(): string | undefined {
  const value = new URLSearchParams(window.location.search).get("channel")?.toLowerCase();
  if (value && CHANNELS.includes(value)) return value;
  try {
    const referrer = new URL(document.referrer);
    const host = referrer.hostname.toLowerCase();
    if (!host || host === window.location.hostname) return undefined;
    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
    if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
    if (host === "facebook.com" || host.endsWith(".facebook.com") || host === "fb.com") return "facebook";
    if (host === "whatsapp.com" || host.endsWith(".whatsapp.com")) return "whatsapp";
    if (/^(www\.)?(google|bing|yahoo|duckduckgo)\./.test(host)) return "search";
    if (host === "nolsaf.com" || host.endsWith(".nolsaf.com")) return undefined;
    return "website";
  } catch { return undefined; }
}
