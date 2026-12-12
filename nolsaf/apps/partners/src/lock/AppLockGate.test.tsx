import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ status: "authenticated", lock: { enabled: true, locked: true, ready: true } }));
vi.mock("react-native", () => ({ ActivityIndicator: "ActivityIndicator", Modal: "Modal", View: "View" }));
vi.mock("@nolsaf/native-ui", () => ({ colors: {} }));
vi.mock("../auth", () => ({ useAuth: () => ({ status: h.status }) }));
vi.mock("./AppLockProvider", () => ({ useAppLock: () => h.lock }));
vi.mock("./LockScreen", () => ({ LockScreen: "LockScreen" }));
import { AppLockGate } from "./AppLockGate";
function modal() { return (AppLockGate({ children: null }) as any).props.children[1].props; }
beforeEach(() => { h.status = "authenticated"; h.lock = { ready: true, enabled: true, locked: true }; });
describe("Native app-lock gate", () => {
  it("blocks authenticated content while saved settings are loading", () => { h.lock.ready = false; h.lock.enabled = false; expect(modal().visible).toBe(true); });
  it("uses a full-screen native modal to cover open account sheets", () => { expect(modal().visible).toBe(true); expect(modal().presentationStyle).toBe("fullScreen"); modal().onRequestClose(); expect(h.lock.locked).toBe(true); });
  it("never blocks the sign-in or MFA screen", () => { h.status = "guest"; expect(modal().visible).toBe(false); });
  it("dismisses protection only after unlock or verified disable", () => { h.lock.locked = false; expect(modal().visible).toBe(false); h.lock.locked = true; h.lock.enabled = false; expect(modal().visible).toBe(false); });
  it("preserves the app subtree when the lock appears", () => { const child = { type: "BookingForm", props: {} } as any; const gate = AppLockGate({ children: child }) as any; expect(gate.props.children[0]).toBe(child); });
});
