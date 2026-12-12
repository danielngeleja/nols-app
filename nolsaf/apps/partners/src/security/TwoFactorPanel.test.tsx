import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ states: [] as any[], setters: [] as any[], refs: [] as any[], callbacks: [] as any[], deps: [] as any[], cleanups: [] as any[], effects: [] as any[], si: 0, ri: 0, ci: 0, ei: 0,
  auth: { token: "session", user: { id: 7 }, adoptSession: vi.fn(), refreshProfile: vi.fn() },
  smsSend: vi.fn(), smsUpdate: vi.fn(), status: vi.fn(), provision: vi.fn(), update: vi.fn(), regenerate: vi.fn(), alert: vi.fn(), pending: vi.fn(), working: vi.fn()
}));
vi.mock("react", () => ({
  useState: (initial: any) => { const i = h.si++; if (!(i in h.states)) h.states[i] = initial; h.setters[i] ??= (v: any) => { h.states[i] = typeof v === "function" ? v(h.states[i]) : v; }; return [h.states[i], h.setters[i]]; },
  useRef: (initial: any) => h.refs[h.ri++] ??= { current: initial },
  useCallback: (fn: any, deps: any[]) => { const i = h.ci++, previous = h.callbacks[i]; if (!previous || deps.some((d, n) => d !== previous.deps[n])) h.callbacks[i] = { fn, deps }; return h.callbacks[i].fn; },
  useEffect: (fn: any, deps: any[]) => { const i = h.ei++, old = h.deps[i]; if (!old || deps.some((d, n) => d !== old[n])) { h.deps[i] = deps; h.effects.push(() => { h.cleanups[i]?.(); h.cleanups[i] = fn(); }); } }
}));
vi.mock("react/jsx-runtime", () => ({ jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }), Fragment: "Fragment" }));
vi.mock("@nolsaf/native-ui", () => ({ AppButton: "AppButton", AppCard: "AppCard", AppInput: "AppInput", AppText: "AppText", colors: { brand: {}, border: "#eee" }, radius: {}, spacing: {}, getErrorMessage: (e: any) => e.message, formatPasskeyError: vi.fn(), registerNativePasskey: vi.fn() }));
vi.mock("lucide-react-native", () => Object.fromEntries(["AlertTriangle", "CheckCircle2", "ChevronRight", "Eye", "EyeOff", "Fingerprint", "History", "KeyRound", "LockKeyhole", "LogOut", "MonitorSmartphone", "ShieldCheck", "Smartphone", "Trash2"].map(s => [s, s])));
vi.mock("react-native", () => ({ ActivityIndicator: "ActivityIndicator", Alert: { alert: h.alert }, Image: "Image", Pressable: "Pressable", StyleSheet: { create: (s: any) => s }, TextInput: "TextInput", View: "View", Linking: {}, Platform: { OS: "android" } }));
vi.mock("../auth", () => ({ useAuth: () => h.auth }));
vi.mock("../lock", () => ({ useAppLock: vi.fn() }));
vi.mock("./BackupCodesPanel", () => ({ BackupCodesPanel: "BackupCodesPanel" }));
vi.mock("./DeleteAccountPanel", () => ({ DeleteAccountPanel: "DeleteAccountPanel" }));
vi.mock("./securityApi", () => ({ sendAccountSms2fa: h.smsSend, updateAccountSms2fa: h.smsUpdate, fetchAccount2faStatus: h.status, provisionAccountTotp: h.provision, updateAccount2fa: h.update, regenerateBackupCodes: h.regenerate,
  fetchAccountSessions: vi.fn(), fetchLoginHistory: vi.fn(), revokeAccountSession: vi.fn(), revokeOtherAccountSessions: vi.fn(), changeAccountPassword: vi.fn(), deleteAccountPasskey: vi.fn(), fetchAccountPasskeys: vi.fn() }));
import { SecurityPanel } from "./AccountSecurityPanels";
let tree: any;
function render() {
  h.si = 0; h.ri = 0; h.ci = 0; h.ei = 0;
  const panel = SecurityPanel({ mode: "2fa", onRecoveryPending: h.pending, onWorking: h.working }) as any;
  tree = panel.type(panel.props); h.effects.splice(0).forEach(fn => fn()); return tree;
}
async function settle() { render(); await new Promise(resolve => setImmediate(resolve)); return render(); }
function nodes(node = tree): any[] { if (!node || typeof node !== "object") return []; const children = [node.props?.children].flat(Infinity); return [node, ...children.flatMap(child => child == null ? [] : nodes(child))]; }
function control(type: string, property: string, value: string) { const result = nodes().find(n => n.type === type && n.props[property] === value); if (!result) throw new Error(`Missing ${value}`); return result.props; }
function text() { return JSON.stringify(tree); }
async function setup() { await settle(); await control("AppButton", "title", "Start authenticator setup").onPress(); render(); control("AppInput", "label", "Authenticator code").onChangeText("123456"); render(); }
beforeEach(() => {
  vi.clearAllMocks(); h.states = []; h.setters = []; h.refs = []; h.callbacks = []; h.deps = []; h.cleanups = []; h.effects = [];
  h.auth.token = "session"; h.auth.adoptSession.mockResolvedValue(undefined); h.auth.refreshProfile.mockResolvedValue(undefined);
  h.status.mockResolvedValue({ totpEnabled: false, smsEnabled: false, phone: "+255700000000" }); h.provision.mockResolvedValue({ secret: "test-secret", qr: "data:test-qr" });
  h.smsSend.mockResolvedValue({ destination: "•••000", cooldownUntil: Date.now() + 60000, expiresAt: Date.now() + 300000 }); h.smsUpdate.mockResolvedValue({ ok: true });
  h.update.mockResolvedValue({ ok: true, token: "new-session", backupCodes: ["TEST-CODE"] }); h.regenerate.mockResolvedValue(["NEW-CODE"]);
});
describe("2FA screen behavior", () => {
  it("never presents failed status loading as 2FA being off", async () => {
    h.status.mockRejectedValue(new Error("Offline")); await settle();
    expect(text()).not.toContain("2FA is not enabled");
    expect(nodes().some(n => n.type === "AppButton" && n.props.title === "Start authenticator setup")).toBe(false);
    expect(control("AppButton", "title", "Retry security status")).toBeTruthy();
  });
  it("keeps setup available after an invalid code without issuing a session", async () => {
    await setup(); h.update.mockRejectedValue(Object.assign(new Error("Invalid code"), { status: 400 }));
    await control("AppButton", "title", "Verify and enable").onPress(); render();
    expect(text()).toContain("Invalid code"); expect(h.auth.adoptSession).not.toHaveBeenCalled();
    expect(control("AppInput", "label", "Authenticator code")).toBeTruthy();
  });
  it("prevents duplicate enable submissions and adopts the verified session", async () => {
    await setup(); let finish!: (value: any) => void;
    h.update.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const button = control("AppButton", "title", "Verify and enable"); const first = button.onPress(); const second = button.onPress();
    expect(h.update).toHaveBeenCalledTimes(1); finish({ ok: true, token: "new-session", backupCodes: ["TEST-CODE"] }); await Promise.all([first, second]); render();
    expect(h.auth.adoptSession).toHaveBeenCalledWith("new-session", { id: 7 });
    expect(nodes().find(n => n.type === "BackupCodesPanel")?.props.codes).toEqual(["TEST-CODE"]);
    expect(text()).toContain("2FA is active"); expect(text()).not.toContain("test-secret");
    expect(h.pending).toHaveBeenLastCalledWith(true);
  });
  it("preserves enabled state and recovery codes when session adoption fails", async () => {
    await setup(); h.auth.adoptSession.mockRejectedValue(new Error("Storage unavailable"));
    await control("AppButton", "title", "Verify and enable").onPress(); render();
    expect(text()).toContain("2FA is active"); expect(text()).toContain("TEST-CODE"); expect(text()).toContain("sign in again");
    expect(nodes().some(n => n.props?.title === "Start authenticator setup")).toBe(false);
  });
  it("shows 2FA off after disable even when profile refresh fails", async () => {
    h.status.mockResolvedValue({ totpEnabled: true }); h.auth.refreshProfile.mockRejectedValue(new Error("Offline")); await settle();
    control("AppInput", "label", "Authenticator or backup code").onChangeText(" 123456 "); render();
    control("AppButton", "title", "Turn off two-factor authentication").onPress();
    h.alert.mock.calls.at(-1)![2].at(-1).onPress(); await settle();
    expect(h.update).toHaveBeenCalledWith("session", { action: "disable", code: "123456" });
    expect(text()).toContain("2FA is not enabled"); expect(text()).toContain("2FA is off.");
  });
  it("keeps regenerated codes visible until the user confirms they saved them", async () => {
    h.status.mockResolvedValue({ totpEnabled: true }); await settle();
    control("AppButton", "title", "Generate new backup codes").onPress(); render();
    control("AppInput", "label", "Current authenticator code").onChangeText("654321"); render();
    await control("AppButton", "title", "Generate new backup codes").onPress(); render();
    expect(h.regenerate).toHaveBeenCalledWith("session", "654321"); expect(h.pending).toHaveBeenLastCalledWith(true);
    nodes().find(n => n.type === "BackupCodesPanel")!.props.onDone(); render();
    expect(h.pending).toHaveBeenLastCalledWith(false); expect(text()).not.toContain("NEW-CODE");
  });
});

describe("SMS and method switching", () => {
  async function smsStatus() { h.status.mockResolvedValue({ totpEnabled: false, smsEnabled: true, phone: "+255700000000" }); await settle(); }
  function confirmAlert() { return h.alert.mock.calls.at(-1)![2].at(-1).onPress(); }
  function enterSms() { control("AppInput", "label", "SMS verification code").onChangeText("123456"); render(); }
  it("shows SMS controls, not an authenticator disable input, for SMS accounts", async () => {
    await smsStatus(); expect(text()).toContain("SMS verification enabled.");
    expect(nodes().some(n => n.props?.label === "Authenticator or backup code")).toBe(false);
    expect(control("AppButton", "title", "Switch to authenticator")).toBeTruthy();
  });
  it("sends SMS and enables only after verification and persisted status readback", async () => {
    await settle(); await control("AppButton", "title", "Set up SMS verification").onPress(); render(); enterSms();
    h.status.mockResolvedValue({ totpEnabled: false, smsEnabled: true });
    control("AppButton", "title", "Verify and enable SMS").onPress(); await settle();
    expect(h.smsUpdate).toHaveBeenCalledWith("session", "enable", "123456"); expect(text()).toContain("SMS verification enabled.");
    expect(h.update).not.toHaveBeenCalled(); expect(h.smsSend).toHaveBeenCalledTimes(1);
  });
  it("disables SMS using its SMS endpoint after confirmation", async () => {
    await smsStatus(); await control("AppButton", "title", "Turn off SMS verification").onPress(); render(); enterSms();
    control("AppButton", "title", "Verify and turn off SMS").onPress();
    expect(h.smsUpdate).not.toHaveBeenCalled();
    h.status.mockResolvedValue({ totpEnabled: false, smsEnabled: false }); confirmAlert(); await settle();
    expect(h.smsUpdate).toHaveBeenCalledWith("session", "disable", "123456"); expect(text()).toContain("2FA is not enabled"); expect(h.update).not.toHaveBeenCalled();
  });
  it("switches SMS to authenticator only after verified SMS disable", async () => {
    await smsStatus(); control("AppButton", "title", "Switch to authenticator").onPress(); confirmAlert(); await settle();
    expect(h.provision).not.toHaveBeenCalled(); enterSms();
    control("AppButton", "title", "Verify and continue").onPress(); h.status.mockResolvedValue({ totpEnabled: false, smsEnabled: false }); confirmAlert(); await settle();
    expect(h.smsUpdate).toHaveBeenCalledWith("session", "disable", "123456"); expect(h.provision).toHaveBeenCalledTimes(1);
    expect(control("AppInput", "label", "Authenticator code")).toBeTruthy(); expect(text()).toContain("2FA is not enabled");
  });
  it("does not turn off the current method if SMS verification fails", async () => {
    await smsStatus(); await control("AppButton", "title", "Turn off SMS verification").onPress(); render(); enterSms();
    h.smsUpdate.mockRejectedValue({ status: 400, message: "Invalid SMS code" });
    control("AppButton", "title", "Verify and turn off SMS").onPress(); confirmAlert(); await settle();
    expect(text()).toContain("2FA is active"); expect(text()).toContain("Invalid SMS code"); expect(h.provision).not.toHaveBeenCalled();
  });
  it("does not claim success when SMS status readback fails", async () => {
    await settle(); await control("AppButton", "title", "Set up SMS verification").onPress(); render(); enterSms(); h.status.mockRejectedValue(new Error("Offline"));
    control("AppButton", "title", "Verify and enable SMS").onPress(); await settle();
    expect(text()).not.toContain("2FA is active"); expect(control("AppButton", "title", "Retry security status")).toBeTruthy();
  });
  it("verifies the authenticator before sending SMS when switching from TOTP", async () => {
    h.status.mockResolvedValue({ totpEnabled: true, smsEnabled: false }); await settle();
    control("AppButton", "title", "Switch to SMS verification").onPress(); confirmAlert(); render();
    expect(h.smsSend).not.toHaveBeenCalled(); control("AppInput", "label", "Authenticator or backup code").onChangeText("123456"); render();
    control("AppButton", "title", "Turn off two-factor authentication").onPress(); h.status.mockResolvedValue({ totpEnabled: false, smsEnabled: false }); confirmAlert(); await settle();
    expect(h.update).toHaveBeenCalledWith("session", { action: "disable", code: "123456" }); expect(h.smsSend).toHaveBeenCalledTimes(1);
    expect(control("AppInput", "label", "SMS verification code")).toBeTruthy(); expect(text()).toContain("2FA is not enabled");
  });
  it("requires a profile phone before offering SMS setup", async () => {
    h.status.mockResolvedValue({ totpEnabled: false, smsEnabled: false, phone: null }); await settle();
    expect(control("AppButton", "title", "Set up SMS verification").disabled).toBe(true);
  });
});

it("preserves one-time backup codes when enabling rotates the session token", async () => {
  await setup(); h.auth.adoptSession.mockImplementation(async () => { h.auth.token = "rotated-session"; });
  await control("AppButton", "title", "Verify and enable").onPress(); await settle();
  expect(nodes().find(n => n.type === "BackupCodesPanel")?.props.codes).toEqual(["TEST-CODE"]);
  expect(h.pending).toHaveBeenLastCalledWith(true);
});
