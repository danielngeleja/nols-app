import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ states: [] as any[], refs: [] as any[], deps: [] as any[], cleanups: [] as any[], effects: [] as any[], callbacks: [] as any[], si: 0, ri: 0, ei: 0, ci: 0,
  review: vi.fn(), close: vi.fn(), signOut: vi.fn(), alert: vi.fn(), working: vi.fn(), token: "session" }));
vi.mock("react", () => ({
  useState: (initial: any) => { const i = h.si++; if (!(i in h.states)) h.states[i] = initial; return [h.states[i], (v: any) => { h.states[i] = typeof v === "function" ? v(h.states[i]) : v; }]; },
  useRef: (initial: any) => h.refs[h.ri++] ??= { current: initial },
  useCallback: (fn: any, deps: any[]) => { const i = h.ci++, old = h.callbacks[i]; if (!old || deps.some((d, n) => d !== old.deps[n])) h.callbacks[i] = { fn, deps }; return h.callbacks[i].fn; },
  useEffect: (fn: any, deps: any[]) => { const i = h.ei++, old = h.deps[i]; if (!old || deps.some((d, n) => d !== old[n])) { h.deps[i] = deps; h.effects.push(() => { h.cleanups[i]?.(); h.cleanups[i] = fn(); }); } }
}));
vi.mock("react/jsx-runtime", () => ({ jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }), Fragment: "Fragment" }));
vi.mock("@nolsaf/native-ui", () => ({ AppButton: "AppButton", AppInput: "AppInput", AppText: "AppText", colors: {}, spacing: {}, getErrorMessage: (e: any, fallback: string) => e.message || fallback }));
vi.mock("react-native", () => ({ View: "View", ActivityIndicator: "ActivityIndicator", StyleSheet: { create: (v: any) => v }, Alert: { alert: h.alert }, AppState: { addEventListener: () => ({ remove: vi.fn() }) } }));
vi.mock("../auth", () => ({ useAuth: () => ({ token: h.token, signOut: h.signOut }) }));
vi.mock("./accountDeletion", () => ({ fetchDeletionReview: h.review, closeAccount: h.close, parseDeletionReview: (v: any) => v }));
import { DeleteAccountPanel } from "./DeleteAccountPanel";
let tree: any;
function render() { h.si = 0; h.ri = 0; h.ei = 0; h.ci = 0; tree = DeleteAccountPanel({ onWorking: h.working }); h.effects.splice(0).forEach(fn => fn()); return tree; }
async function settle() { render(); await new Promise(resolve => setImmediate(resolve)); render(); }
function nodes(node = tree): any[] { return !node || typeof node !== "object" ? [] : [node, ...[node.props?.children].flat(Infinity).flatMap(child => child == null ? [] : nodes(child))]; }
function button(title: string) { const b = nodes().find(n => n.type === "AppButton" && n.props.title === title); if (!b) throw new Error(`Missing ${title}`); return b.props; }
const eligible = { eligible: true, confirmationName: "Saved Name", blockers: [], checkedAt: "2026-12-12T00:00:00Z" };
const blocked = { ...eligible, eligible: false, blockers: [{ code: "BOOKINGS", title: "Accommodation bookings", count: 2, action: "Complete the stay.", href: "/owner/bookings" }] };
beforeEach(() => {
  vi.clearAllMocks(); h.states = []; h.refs = []; h.deps = []; h.cleanups = []; h.effects = []; h.callbacks = []; h.token = "session";
  h.review.mockResolvedValue(eligible); h.close.mockResolvedValue(undefined); h.signOut.mockResolvedValue(undefined);
});
async function confirm() { await settle(); button("Review account closure").onPress(); render(); nodes().find(n => n.type === "AppInput")!.props.onChangeText("Saved Name"); render(); button("Permanently close account").onPress(); return h.alert.mock.calls.at(-1)![2].at(-1).onPress; }
it("shows real blockers and never exposes a delete action while blocked", async () => {
  h.review.mockResolvedValue(blocked); await settle(); expect(JSON.stringify(tree)).toContain("Complete the stay."); expect(JSON.stringify(tree)).toContain('"children":2');
  expect(nodes().some(n => n.props?.title === "Review account closure")).toBe(false); expect(h.close).not.toHaveBeenCalled();
});
it("keeps deletion unavailable when the review API fails", async () => {
  h.review.mockRejectedValue(new Error("Unavailable")); await settle(); expect(JSON.stringify(tree)).toContain("Unavailable");
  expect(nodes().some(n => n.props?.title === "Review account closure")).toBe(false);
});
it("uses the reviewed saved name and signs out only after confirmed closure", async () => {
  const finish = await confirm(); expect(h.close).not.toHaveBeenCalled(); finish(); await settle();
  expect(h.close).toHaveBeenCalledWith("session", "Saved Name"); expect(h.signOut).toHaveBeenCalledTimes(1);
});
it("shows new server blockers without signing out if obligations changed before confirmation", async () => {
  const finish = await confirm(); h.close.mockRejectedValue({ status: 409, message: "Complete outstanding responsibilities", payload: { review: blocked } }); finish(); await settle();
  expect(h.signOut).not.toHaveBeenCalled(); expect(JSON.stringify(tree)).toContain("Accommodation bookings"); expect(nodes().some(n => n.props?.title === "Permanently close account")).toBe(false);
});
it("prevents duplicate closure submissions", async () => {
  const finish = await confirm(); let done!: () => void; h.close.mockImplementation(() => new Promise<void>(resolve => { done = resolve; })); finish(); finish(); expect(h.close).toHaveBeenCalledTimes(1); done(); await settle();
});
