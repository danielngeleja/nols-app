import { describe, expect, it } from "vitest";
import { formatLoginPause, loginPauseFromError, loginPauseRemaining } from "./loginPause";

describe("server-driven sign-in pause", () => {
  it("uses the existing deadline rather than restarting the advertised window", () => {
    const pause = loginPauseFromError({ status: 429, payload: { cooldownUntil: 160_000, retryAfterSeconds: 900 } }, 100_000);
    expect(pause).toEqual({ until: 160_000, totalSeconds: 60 });
    expect(loginPauseRemaining(pause, 123_500)).toBe(37);
    expect(loginPauseRemaining(pause, 160_000)).toBe(0);
    expect(loginPauseRemaining(pause, 999_000)).toBe(0);
  });
  it("supports account lockouts and server retry intervals", () => {
    expect(loginPauseFromError({ status: 423, payload: { lockedUntil: 400_000 } }, 100_000)?.until).toBe(400_000);
    expect(loginPauseFromError({ status: 429, payload: { retryAfterSeconds: 42 } }, 100_000)?.until).toBe(142_000);
    expect(loginPauseFromError({ status: 429, payload: { retryAfterMs: 2000 } }, 100_000)?.until).toBe(102_000);
  });
  it("does not invent a countdown from an error message or malformed metadata", () => {
    const pause = loginPauseFromError({ status: 429, message: "Please wait 15 minutes", payload: { cooldownUntil: "900000", retryAfterSeconds: NaN } }, 100_000);
    expect(pause).toEqual({ until: null, totalSeconds: 0 }); expect(loginPauseRemaining(pause)).toBeNull();
    expect(loginPauseFromError({ status: 401, message: "Incorrect password" })).toBeNull();
  });
  it("formats real remaining time for the counter", () => {
    expect(formatLoginPause(900)).toBe("15:00"); expect(formatLoginPause(61)).toBe("01:01");
    expect(formatLoginPause(0)).toBe("00:00"); expect(formatLoginPause(3661)).toBe("1:01:01");
  });
});
