/** JWT expiry is only an offline fallback. Authorization remains on the API. */
export function tokenExpiry(token: string): number | null {
  try {
    const part = token.split(".")[1]; if (!part || part.length > 32768) return null;
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let bits = 0, value = 0, decoded = "";
    for (const ch of part.replace(/-/g,"+").replace(/_/g,"/").replace(/=+$/,"")) { const digit = alphabet.indexOf(ch); if (digit < 0) return null; value = (value << 6) | digit; bits += 6; if (bits >= 8) { bits -= 8; decoded += String.fromCharCode((value >> bits) & 255); } }
    const exp = JSON.parse(decoded).exp;
    return typeof exp === "number" && Number.isSafeInteger(exp * 1000) && exp > 0 ? exp * 1000 : null;
  } catch { return null; }
}
type SessionMetadata = { ok?: boolean; remainingSec?: number | null; expiresAt?: string | null };
export function sessionDeadline(value: SessionMetadata, requestedAt: number): number | null {
  if (value?.ok !== true || typeof value.remainingSec !== "number" || !Number.isFinite(value.remainingSec) || value.remainingSec < 0 || typeof value.expiresAt !== "string" || !Number.isFinite(Date.parse(value.expiresAt))) return null;
  return requestedAt + value.remainingSec * 1000;
}
export function startSessionMonitor({ token, load, expire, isActive }: { token: string; load: (signal: AbortSignal) => Promise<SessionMetadata>; expire: (token: string) => void; isActive: () => boolean }) {
  let stopped = false, checking = false, deadline: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | null = null;
  const checkDeadline = () => { if (!stopped && deadline != null && Date.now() >= deadline) { stopped = true; if (timer) clearTimeout(timer); expire(token); return true; } return false; };
  const schedule = () => { if (timer) clearTimeout(timer); if (stopped || deadline == null) return; if (checkDeadline()) return; timer = setTimeout(() => { if (!checkDeadline()) schedule(); }, Math.min(deadline - Date.now(), 2147483647)); };
  const refresh = async () => {
    if (stopped || checking || !isActive() || checkDeadline()) return;
    checking = true; const requestedAt = Date.now(); controller = new AbortController();
    const timeout = setTimeout(() => controller?.abort(), 8000);
    try { const metadata = await load(controller.signal); if (!stopped) { deadline = sessionDeadline(metadata, requestedAt) ?? deadline ?? tokenExpiry(token); schedule(); } }
    catch { if (!stopped) { deadline ??= tokenExpiry(token); schedule(); } }
    finally { clearTimeout(timeout); checking = false; controller = null; }
  };
  const fallback = tokenExpiry(token);
  if (fallback != null && fallback > Date.now()) { deadline = fallback; schedule(); }
  void refresh();
  const poll = setInterval(() => { void refresh(); }, 60000);
  return { resume: () => { if (!checkDeadline()) void refresh(); }, stop: () => { stopped = true; if (timer) clearTimeout(timer); clearInterval(poll); controller?.abort(); } };
}
