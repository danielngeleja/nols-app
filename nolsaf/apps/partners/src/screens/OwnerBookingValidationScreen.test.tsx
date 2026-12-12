import { beforeEach, afterEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ states: [] as any[], refs: [] as any[], deps: [] as any[], effects: [] as any[], cleanups: [] as any[], si: 0, ri: 0, ei: 0, lookup: vi.fn() }));
vi.mock("react", () => ({ useState: (initial: any) => { const i = h.si++; if (!(i in h.states)) h.states[i] = initial; return [h.states[i], (v: any) => { h.states[i] = v; }]; }, useRef: (initial: any) => h.refs[h.ri++] ??= { current: initial }, useMemo: (fn: any) => fn(), useEffect: (fn: any, deps: any[]) => { const i = h.ei++; if (!h.deps[i] || deps.some((d, n) => d !== h.deps[i][n])) { h.deps[i] = deps; h.effects.push(() => { h.cleanups[i]?.(); h.cleanups[i] = fn(); }); } } }));
vi.mock("react/jsx-runtime", () => ({ jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }), Fragment: "Fragment" }));
vi.mock("@nolsaf/native-ui", () => ({ AppText: "AppText", AppButton: "AppButton", ConfirmSheet: "ConfirmSheet", colors: { accent: {}, brand: {} }, spacing: {}, radius: {} }));
vi.mock("react-native", () => ({ ActivityIndicator: "ActivityIndicator", Modal: "Modal", Pressable: "Pressable", ScrollView: "ScrollView", TextInput: "TextInput", View: "View", Platform: { OS: "android" }, StyleSheet: { create: (v: any) => v, hairlineWidth: 0.5 } }));
vi.mock("expo-camera", () => ({ CameraView: "CameraView", useCameraPermissions: () => [{ granted: true }, vi.fn()] }));
vi.mock("lucide-react-native", () => Object.fromEntries(["AlertCircle", "ArrowLeft", "ArrowRight", "BedDouble", "CheckCircle2", "FileCheck2", "Moon", "Phone", "QrCode", "ScanLine", "ShieldCheck", "KeyRound", "RotateCcw", "Clock3"].map(n => [n, n])));
vi.mock("../auth", () => ({ useAuth: () => ({ token: "session" }) }));
vi.mock("../ownerBookings", () => ({ validateOwnerBookingCode: h.lookup, confirmOwnerCheckin: vi.fn(), formatDate: String, formatTzs: String }));
vi.mock("./GuestCodeRecoverySheet", () => ({ GuestCodeRecoverySheet: "GuestCodeRecoverySheet" }));
vi.mock("../lib/env", () => ({ env: { apiUrl: "http://localhost:4000", webUrl: "" } }));
import { OwnerBookingValidationScreen } from "./OwnerBookingValidationScreen";
let tree: any;
function render() { h.si = h.ri = h.ei = 0; tree = OwnerBookingValidationScreen({ onBack: vi.fn() }); h.effects.splice(0).forEach(fn => fn()); }
function nodes(node = tree): any[] { if (!node || typeof node !== "object") return []; if (Array.isArray(node)) return node.flatMap(n => nodes(n)); return [node, ...nodes(node.props?.children ?? null)]; }
function input() { return nodes().find(n => n.type === "TextInput").props; }
beforeEach(() => { vi.useFakeTimers(); h.states = []; h.refs = []; h.deps = []; h.effects = []; h.cleanups = []; h.lookup.mockReset(); h.lookup.mockResolvedValue({ details: null }); render(); });
afterEach(() => { h.cleanups.forEach(fn => fn?.()); vi.useRealTimers(); });
it("looks up a completed code once without a submit button", async () => {
  input().onChangeText("abc1234"); render(); await vi.advanceTimersByTimeAsync(300); expect(h.lookup).not.toHaveBeenCalled();
  input().onChangeText("abc12345"); render(); await vi.advanceTimersByTimeAsync(300); render();
  expect(h.lookup).toHaveBeenCalledExactlyOnceWith({ token: "session", code: "ABC12345" });
  await vi.advanceTimersByTimeAsync(1000); render(); expect(h.lookup).toHaveBeenCalledTimes(1);
  expect(nodes().some(n => n.props?.title === "Find booking")).toBe(false);
  expect(input().style.opacity).toBe(0);
});
it("supports pasted spacing and allows a different code after an error", async () => {
  input().onChangeText("ABCD 1234"); render(); await vi.advanceTimersByTimeAsync(300); render();
  expect(h.lookup).toHaveBeenLastCalledWith({ token: "session", code: "ABCD1234" });
  input().onChangeText("EFGH5678"); render(); await vi.advanceTimersByTimeAsync(300); render();
  expect(h.lookup).toHaveBeenLastCalledWith({ token: "session", code: "EFGH5678" });
  expect(h.lookup).toHaveBeenCalledTimes(2);
});

it("stops automatic lookups during the server lockout", async () => {
  h.lookup.mockRejectedValueOnce({ status: 429, payload: { error: "Paused", lockedUntil: Date.now() + 60000, remainingAttempts: 0 } });
  input().onChangeText("ABCD1234"); render(); await vi.advanceTimersByTimeAsync(300); render();
  expect(input().editable).toBe(false);
  expect(JSON.stringify(tree)).toContain("Code checks are paused");
  await vi.advanceTimersByTimeAsync(3000); render(); expect(h.lookup).toHaveBeenCalledTimes(1);
});
it("connects the lost-code action to native guest recovery", () => {
  nodes().find(n => n.type === "Pressable" && JSON.stringify(n.props.children).includes("Guest lost their code?")).props.onPress(); render();
  expect(nodes().find(n => n.type === "GuestCodeRecoverySheet").props.token).toBe("session");
});
it("blocks confirmation for a used booking", async () => {
  h.lookup.mockResolvedValueOnce({ details: { bookingId: 1, property: { title: "Home" }, personal: { fullName: "Guest Name", phone: "123" }, booking: { status: "CHECKED_IN", checkIn: "2026-12-11", checkOut: "2026-12-12", totalAmount: "100", nights: 1, roomType: "Room" } }, eligibility: { canValidate: false, status: "CODE_NOT_ACTIVE", reason: "Used" } });
  input().onChangeText("ABCD1234"); render(); await vi.advanceTimersByTimeAsync(300); render();
  expect(JSON.stringify(tree)).toContain("Already checked in");
  const confirm = nodes().find(n => n.type === "Pressable" && JSON.stringify(n.props.children).includes("Confirm check in"));
  expect(confirm.props.disabled).toBe(true);
});
