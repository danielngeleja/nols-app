// Store links for the NoLSAF Driver app. They live in the website, never in an API
// response or a URL, so nothing outside the code can point drivers at another page.
// Set NEXT_PUBLIC_DRIVER_APP_IOS_URL once the app is live on the App Store.

const PLAY_DEFAULT = "https://play.google.com/store/apps/details?id=com.nolsaf.driver";

function safeStoreUrl(raw: string | undefined, host: string): string | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === host ? url.toString() : null;
  } catch {
    return null;
  }
}

export const DRIVER_APP_ANDROID_URL =
  safeStoreUrl(process.env.NEXT_PUBLIC_DRIVER_APP_ANDROID_URL, "play.google.com") ?? PLAY_DEFAULT;

export const DRIVER_APP_IOS_URL = safeStoreUrl(process.env.NEXT_PUBLIC_DRIVER_APP_IOS_URL, "apps.apple.com");

export type DriverDevice = "android" | "ios" | "desktop";

/** Which store fits this browser. iPads that report a Mac are caught by touch support. */
export function detectDriverDevice(): DriverDevice {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  if (/macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1) return "ios";
  return "desktop";
}
