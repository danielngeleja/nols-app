import { test } from "node:test";
import assert from "node:assert/strict";
import { formatLoginPause, loginPauseFromError, loginPauseRemaining } from "./loginPause.ts";

test("uses the server lockout deadline instead of parsing error text", () => {
  const pause = loginPauseFromError({ status: 423, message: "Try again soon", payload: { code: "ACCOUNT_LOCKED", lockedUntil: 160_000 } }, 100_000);
  assert.deepEqual(pause, { until: 160_000, totalSeconds: 60 });
  assert.equal(loginPauseRemaining(pause, 115_000), 45);
  assert.equal(formatLoginPause(60), "01:00");
});

test("keeps an unknown retry time paused and ignores account suspension", () => {
  assert.deepEqual(loginPauseFromError({ status: 429, payload: {} }), { until: null, totalSeconds: 0 });
  assert.equal(loginPauseFromError({ status: 403, payload: { code: "ACCOUNT_SUSPENDED" } }), null);
});
