import { describe, expect, it, vi } from "vitest";

import { GIVE_UP_AFTER, OPEN_AFTER, restoreSession, sessionEnded } from "./restoreSession";
import type { AuthUser } from "./types";

const saved = { id: 7, role: "CUSTOMER", name: "Saved" } as AuthUser;
const fresh = { id: 7, role: "CUSTOMER", name: "Fresh" } as AuthUser;
const offline = Object.assign(new Error("offline"), { status: 0 });

function run(answers: unknown[], over: { saved?: AuthUser | null; live?: () => boolean; wait?: (ms: number) => Promise<void> } = {}) {
  const calls = { open: vi.fn(), ended: vi.fn(), giveUp: vi.fn() };
  const ask = vi.fn(async () => {
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next;
  });
  // The two clocks never ring unless a test says so; retries go on at once.
  const wait = over.wait ?? ((ms: number) => (ms === OPEN_AFTER || ms === GIVE_UP_AFTER ? new Promise<void>(() => undefined) : Promise.resolve()));
  const done = restoreSession({ token: "t", saved: over.saved === undefined ? saved : over.saved, ask, live: over.live ?? (() => true), wait, ...calls });
  return { ...calls, ask, done };
}

describe("keeping people signed in", () => {
  it("ends a session only when our server says so", () => {
    expect(sessionEnded({ status: 401 })).toBe(true);
    expect(sessionEnded({ status: 403, payload: { code: "ACCOUNT_SUSPENDED" } })).toBe(true);
    for (const status of [undefined, 0, 403, 404, 408, 429, 500, 502, 503]) expect(sessionEnded({ status })).toBe(false);
    expect(sessionEnded(undefined)).toBe(false);
  });

  it("opens with the saved account offline and refreshes it when the internet is back", async () => {
    const t = run([offline, offline, fresh]);
    await t.done;
    expect(t.open.mock.calls).toEqual([[saved], [fresh]]);
    expect(t.ended).not.toHaveBeenCalled();
  });

  it("opens with the saved account when no answer comes", async () => {
    const open = vi.fn();
    void restoreSession({ token: "t", saved, ask: () => new Promise(() => undefined), live: () => true, open, ended: vi.fn(), giveUp: vi.fn(), wait: () => Promise.resolve() });
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith(saved));
  });

  it("signs out on a refused session, also after opening with the saved account", async () => {
    const t = run([offline, Object.assign(new Error("ended"), { status: 401 })]);
    await t.done;
    expect(t.open).toHaveBeenCalledTimes(1);
    expect(t.ended).toHaveBeenCalledTimes(1);
  });

  it("does not take a Wi-Fi page for an account", async () => {
    const t = run(["<html>", null, fresh], { saved: null });
    await t.done;
    expect(t.open.mock.calls).toEqual([[fresh]]);
  });

  it("does not trap someone whose account was never saved, and keeps the sign-in", async () => {
    const calls = { open: vi.fn(), ended: vi.fn(), giveUp: vi.fn() };
    void restoreSession({ token: "t", saved: null, ask: () => new Promise(() => undefined), live: () => true, wait: () => Promise.resolve(), ...calls });
    await vi.waitFor(() => expect(calls.giveUp).toHaveBeenCalledTimes(1));
    expect(calls.ended).not.toHaveBeenCalled();
  });

  it("changes nothing once the person has signed out", async () => {
    let live = true;
    const t = run([], { live: () => live });
    live = false;
    await t.done;
    expect(t.open).not.toHaveBeenCalled();
    expect(t.ended).not.toHaveBeenCalled();
  });
});
