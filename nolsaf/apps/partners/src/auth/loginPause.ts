import type { ApiError } from "@nolsaf/native-ui";

export type LoginPause = { until: number | null; totalSeconds: number };

/** Timings come from the server, never from the wording of its error message. */
export function loginPauseFromError(error: unknown, now = Date.now()): LoginPause | null {
  const failure = error as ApiError | undefined;
  const payload = failure?.payload as { code?: string; lockedUntil?: unknown; cooldownUntil?: unknown; retryAfterSeconds?: unknown; retryAfterMs?: unknown } | undefined;
  if (failure?.status !== 429 && failure?.status !== 423 && payload?.code !== "ACCOUNT_LOCKED") return null;
  const positiveNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  const deadline = positiveNumber(payload?.lockedUntil) ?? positiveNumber(payload?.cooldownUntil);
  const seconds = positiveNumber(payload?.retryAfterSeconds);
  const milliseconds = positiveNumber(payload?.retryAfterMs);
  const until = deadline ?? (seconds ? now + seconds * 1000 : milliseconds ? now + milliseconds : null);
  return { until, totalSeconds: until == null ? 0 : Math.max(0, Math.ceil((until - now) / 1000)) };
}

export function loginPauseRemaining(pause: LoginPause | null, now = Date.now()) {
  return pause?.until == null ? null : Math.max(0, Math.ceil((pause.until - now) / 1000));
}

export function formatLoginPause(seconds: number) {
  const value = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const remainder = String(value % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}` : `${String(minutes).padStart(2, "0")}:${remainder}`;
}
