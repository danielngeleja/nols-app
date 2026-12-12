export type SessionInvalidation = { token: string; code: string | null };
const listeners = new Set<(event: SessionInvalidation) => void>();
export function subscribeSessionInvalidation(listener: (event: SessionInvalidation) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function reportSessionInvalidation(path: string, token: string | null | undefined, status: number, payload: unknown) {
  if (!token) return;
  const code = payload && typeof payload === "object" && "code" in payload ? String(payload.code) : null;
  const explicit = code === "SESSION_EXPIRED" || code === "SESSION_REVOKED";
  if (status !== 401 && !(status === 403 && explicit)) return;
  const entry = /^\/api\/auth\/(?:login(?:-password)?|mfa|register|send-otp|verify-otp|forgot-password|reset-password|passkeys|logout)(?:\/|$|\?)/.test(path);
  if (entry && !explicit) return;
  for (const listener of listeners) { try { listener({ token, code }); } catch { /* Never replace the original API error. */ } }
}
