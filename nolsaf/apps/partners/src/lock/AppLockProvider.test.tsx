import { beforeEach, describe, expect, it, vi } from "vitest";
const harness = vi.hoisted(() => ({
  states: [] as any[], setters: [] as any[], refs: [] as any[], deps: [] as any[], cleanups: [] as any[], pending: [] as Array<() => any>, stateIndex: 0, refIndex: 0, effectIndex: 0,
  status: "authenticated", enabled: true, supported: true, storageFailure: false, listeners: [] as Array<(state: string) => void>,
  attempt: vi.fn(), authenticate: vi.fn(), persist: vi.fn()
}));
vi.mock("react", () => ({
  createContext: () => ({ Provider: "Provider" }), useContext: vi.fn(),
  useState: (initial: any) => {
    const i = harness.stateIndex++;
    if (!(i in harness.states)) harness.states[i] = initial;
    harness.setters[i] ??= (next: any) => { harness.states[i] = typeof next === "function" ? next(harness.states[i]) : next; };
    return [harness.states[i], harness.setters[i]];
  },
  useRef: (initial: any) => { const i = harness.refIndex++; return harness.refs[i] ??= { current: initial }; },
  useCallback: (fn: any) => fn,
  useEffect: (effect: any, deps: any[]) => {
    const i = harness.effectIndex++, previous = harness.deps[i];
    if (!previous || deps.some((value, index) => value !== previous[index])) { harness.deps[i] = deps; harness.pending.push(() => { harness.cleanups[i]?.(); harness.cleanups[i] = effect(); }); }
  }
}));
vi.mock("react/jsx-runtime", () => ({ jsx: (type: any, props: any) => ({ type, props }) }));
vi.mock("react-native", () => ({ AppState: { addEventListener: (_event: string, fn: (state: string) => void) => { harness.listeners.push(fn); return { remove: () => { harness.listeners = harness.listeners.filter(item => item !== fn); } }; } } }));
vi.mock("../auth", () => ({ useAuth: () => ({ status: harness.status }) }));
vi.mock("../lib/appLock", () => ({
  isAppLockEnabled: async () => { if (harness.storageFailure) throw new Error("Storage unavailable"); return harness.enabled; },
  getLockCapability: async () => ({ supported: harness.supported, biometric: harness.supported, kind: harness.supported ? "fingerprint" : null }),
  attemptLock: harness.attempt, authenticateLock: harness.authenticate, setAppLockEnabledFlag: harness.persist
}));
import { AppLockProvider } from "./AppLockProvider";
function render() {
  harness.stateIndex = 0; harness.refIndex = 0; harness.effectIndex = 0;
  const tree = AppLockProvider({ children: null }) as any;
  const effects = harness.pending.splice(0); effects.forEach(effect => effect());
  return tree.props.value;
}
async function ready() { render(); await new Promise(resolve => setImmediate(resolve)); return render(); }
beforeEach(() => {
  vi.restoreAllMocks(); vi.clearAllMocks();
  harness.states = []; harness.setters = []; harness.refs = []; harness.deps = []; harness.cleanups = []; harness.pending = []; harness.listeners = [];
  harness.status = "authenticated"; harness.enabled = true; harness.supported = true; harness.storageFailure = false;
});
describe("App lock session lifecycle", () => {
  it("requires unlock when a saved authenticated session is restored", async () => {
    const lock = await ready(); expect(lock.ready).toBe(true); expect(lock.enabled).toBe(true); expect(lock.locked).toBe(true);
  });
  it("keeps a saved lock enabled even when capability checking fails", async () => {
    harness.supported = false; const lock = await ready(); expect(lock.enabled).toBe(true); expect(lock.locked).toBe(true);
  });
  it("does not unlock on cancellation and unlocks only on successful verification", async () => {
    let lock = await ready(); harness.attempt.mockResolvedValue("cancelled");
    await lock.unlock(); expect(render().locked).toBe(true);
    harness.attempt.mockResolvedValue("ok"); await render().unlock(); expect(render().locked).toBe(false);
  });
  it("preserves a short app switch and re-locks after 30 seconds", async () => {
    let now = 100000; vi.spyOn(Date, "now").mockImplementation(() => now);
    const lock = await ready(); harness.attempt.mockResolvedValue("ok"); await lock.unlock();
    harness.listeners.forEach(fn => fn("background")); now += 20000; harness.listeners.forEach(fn => fn("active"));
    expect(render().locked).toBe(false);
    harness.listeners.forEach(fn => fn("background")); now += 30000; harness.listeners.forEach(fn => fn("active"));
    expect(render().locked).toBe(true);
  });
  it("does not disable protection when confirmation is cancelled", async () => {
    const lock = await ready(); harness.authenticate.mockResolvedValue(false);
    expect(await lock.disable()).toBe(false); expect(render().enabled).toBe(true); expect(harness.persist).not.toHaveBeenCalled();
  });
  it("persists a confirmed disable and unlocks the existing screen", async () => {
    const lock = await ready(); harness.authenticate.mockResolvedValue(true);
    expect(await lock.disable()).toBe(true); expect(render().enabled).toBe(false); expect(render().locked).toBe(false); expect(harness.persist).toHaveBeenCalledWith(false);
  });
  it("fails closed when secure storage cannot be read", async () => {
    harness.enabled = false; harness.storageFailure = true;
    const lock = await ready(); expect(lock.ready).toBe(true); expect(lock.enabled).toBe(true); expect(lock.locked).toBe(true);
  });
  it("supports lock-now after a successful unlock", async () => {
    const lock = await ready(); harness.attempt.mockResolvedValue("ok"); await lock.unlock();
    expect(render().locked).toBe(false); render().lockNow(); expect(render().locked).toBe(true);
  });
  it("requires confirmation before enabling and writes no flag on cancellation", async () => {
    harness.enabled = false; const lock = await ready(); harness.authenticate.mockResolvedValue(false);
    expect(await lock.enable()).toBe(false); expect(render().enabled).toBe(false); expect(harness.persist).not.toHaveBeenCalled();
    harness.authenticate.mockResolvedValue(true); expect(await render().enable()).toBe(true);
    expect(render().enabled).toBe(true); expect(harness.persist).toHaveBeenCalledWith(true);
  });
  it("does not launch a second native verification while one is pending", async () => {
    const lock = await ready(); let finish!: (result: boolean) => void;
    harness.authenticate.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const first = lock.disable(); expect(await lock.disable()).toBe(false); expect(await lock.unlock()).toBe("cancelled");
    expect(harness.authenticate).toHaveBeenCalledTimes(1); expect(harness.attempt).not.toHaveBeenCalled();
    finish(true); expect(await first).toBe(true);
  });
  it("keeps protection when secure storage cannot save a disable", async () => {
    const lock = await ready(); harness.authenticate.mockResolvedValue(true); harness.persist.mockRejectedValueOnce(new Error("Storage unavailable"));
    await expect(lock.disable()).rejects.toThrow("Storage unavailable"); expect(render().enabled).toBe(true);
  });
  it("recovers after an unexpected native unlock error without unlocking", async () => {
    const lock = await ready(); harness.attempt.mockRejectedValueOnce(new Error("Unavailable"));
    expect(await lock.unlock()).toBe("failed"); expect(render().locked).toBe(true);
    harness.attempt.mockResolvedValue("ok"); expect(await render().unlock()).toBe("ok"); expect(render().locked).toBe(false);
  });

});
