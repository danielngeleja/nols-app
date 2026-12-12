import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ available: true, platform: { OS: "android" }, authenticate: vi.fn(), hardware: vi.fn(), enrolled: vi.fn(), level: vi.fn(), types: vi.fn(), get: vi.fn(), set: vi.fn(), remove: vi.fn() }));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => mocks.available ? {} : null }));
vi.mock("expo-secure-store", () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6, getItemAsync: mocks.get, setItemAsync: mocks.set, deleteItemAsync: mocks.remove }));
vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("expo-local-authentication", () => ({ hasHardwareAsync: mocks.hardware, isEnrolledAsync: mocks.enrolled, getEnrolledLevelAsync: mocks.level, supportedAuthenticationTypesAsync: mocks.types, authenticateAsync: mocks.authenticate, SecurityLevel: { NONE: 0 }, AuthenticationType: { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 } }));
import { attemptLock, getLockCapability, isAppLockEnabled, setAppLockEnabledFlag } from "./appLock";
beforeEach(() => {
  vi.clearAllMocks(); mocks.available = false; mocks.platform.OS = "android";
});
describe("Partners device-lock storage and fail-closed behavior", () => {
  it("does not claim support or unlock when the native module is absent", async () => {
    expect(await getLockCapability()).toEqual({ supported: false, biometric: false, kind: null });
    expect(await attemptLock("Unlock")).toBe("failed");
  });
  it("stores the Partners preference separately from traveller with device-only protection", async () => {
    await setAppLockEnabledFlag(true);
    expect(mocks.set).toHaveBeenCalledWith("nolsaf.partners.appLock.enabled", "1", { keychainAccessible: 6 });
    mocks.get.mockResolvedValue("1");
    expect(await isAppLockEnabled()).toBe(true);
    await setAppLockEnabledFlag(false);
    expect(mocks.remove).toHaveBeenCalledWith("nolsaf.partners.appLock.enabled");
  });
  it("does not offer app lock on web", async () => {
    mocks.platform.OS = "web";
    expect(await getLockCapability()).toEqual({ supported: false, biometric: false, kind: null });
  });
  it("supports a phone passcode even when no biometrics are enrolled", async () => {
    mocks.available = true; mocks.hardware.mockResolvedValue(false); mocks.enrolled.mockResolvedValue(false); mocks.level.mockResolvedValue(1); mocks.types.mockResolvedValue([]);
    expect(await getLockCapability()).toEqual({ supported: true, biometric: false, kind: null });
  });
  it("recognises enrolled face authentication", async () => {
    mocks.available = true; mocks.hardware.mockResolvedValue(true); mocks.enrolled.mockResolvedValue(true); mocks.level.mockResolvedValue(3); mocks.types.mockResolvedValue([2]);
    expect(await getLockCapability()).toEqual({ supported: true, biometric: true, kind: "face" });
  });
  it("requires native success; cancellation, failure and lockout do not unlock", async () => {
    mocks.available = true;
    for (const [error, outcome] of [["user_cancel", "cancelled"], ["lockout", "lockout"], ["authentication_failed", "failed"]]) {
      mocks.authenticate.mockResolvedValue({ success: false, error });
      expect(await attemptLock("Unlock Partners")).toBe(outcome);
    }
    mocks.authenticate.mockResolvedValue({ success: true });
    expect(await attemptLock("Unlock Partners")).toBe("ok");
    expect(mocks.authenticate).toHaveBeenLastCalledWith(expect.objectContaining({ disableDeviceFallback: false }));
  });
});
