/** Opaque, reporting-only token from a public Sales Partner portfolio. */
const KEY = "nolsaf.salesPortfolioVisit";
const PATTERN = /^[a-f0-9]{32}$/;
const MAX_AGE_MS = 30 * 86_400_000;

export function saveSalesPortfolioToken(token: string): void {
  if (typeof window === "undefined" || !PATTERN.test(token)) return;
  try { window.sessionStorage.setItem(KEY, JSON.stringify({ token, at: Date.now() })); } catch { /* Browsing still works. */ }
}

export function captureSalesPortfolioTokenFromUrl(): void {
  if (typeof window === "undefined") return;
  const token = new URLSearchParams(window.location.search).get("sdv");
  if (token) saveSalesPortfolioToken(token);
}

export function readSalesPortfolioToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(KEY) || "null") as { token?: string; at?: number } | null;
    if (parsed?.token && PATTERN.test(parsed.token) && parsed.at && Date.now() - parsed.at <= MAX_AGE_MS) return parsed.token;
  } catch { /* Browsing still works. */ }
  return null;
}
