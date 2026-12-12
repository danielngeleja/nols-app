import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ states: [] as any[], refs: [] as any[], effects: [] as any[], deps: [] as any[], cleanups: [] as any[], si: 0, ri: 0, ei: 0, load: vi.fn(), checkout: vi.fn(), validate: vi.fn() }));
vi.mock("react", () => ({ useState: (initial: any) => { const i = h.si++; if (!(i in h.states)) h.states[i] = initial; return [h.states[i], (v: any) => { h.states[i] = typeof v === "function" ? v(h.states[i]) : v; }]; }, useRef: (initial: any) => h.refs[h.ri++] ??= { current: initial }, useMemo: (fn: any) => fn(), useCallback: (fn: any) => fn, useEffect: (fn: any, deps: any[]) => { const i = h.ei++; /* Only the mount effect is needed in this renderer. */ if (!h.deps[i]) { h.deps[i] = deps; h.effects.push(() => { h.cleanups[i] = fn(); }); } } }));
vi.mock("react/jsx-runtime", () => ({ jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }), Fragment: "Fragment" }));
vi.mock("@nolsaf/native-ui", () => ({ AppText: "AppText", AppButton: "AppButton", AppInput: "AppInput", StateView: "StateView", apiRequest: vi.fn(), colors: { accent: {}, brand: {} }, spacing: {}, radius: {} }));
vi.mock("react-native", () => ({ ActivityIndicator: "ActivityIndicator", AppState: { addEventListener: () => ({ remove: vi.fn() }) }, Modal: "Modal", Pressable: "Pressable", RefreshControl: "RefreshControl", ScrollView: "ScrollView", TextInput: "TextInput", View: "View", StyleSheet: { create: (v: any) => v, hairlineWidth: 0.5 } }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("lucide-react-native", () => Object.fromEntries(["ArrowRight", "ArrowUpRight", "ArrowUpDown", "CalendarCheck", "CalendarDays", "CheckCircle2", "ChevronRight", "LogIn", "LogOut", "RefreshCw", "ScanLine", "Search", "Star", "X"].map(n => [n, n])));
vi.mock("../auth", () => ({ useAuth: () => ({ token: "session" }) }));
vi.mock("../ownerBookings", async original => ({ ...await original<typeof import("../ownerBookings")>(), confirmOwnerCheckout: h.checkout }));
vi.mock("../ownerBookings/bookingWorkspace", async original => ({ ...await original<typeof import("../ownerBookings/bookingWorkspace")>(), loadBookingWorkspace: h.load }));
import { OwnerBookingsScreen } from "./OwnerBookingsScreen";
let tree: any;
function render() { h.si = h.ri = h.ei = 0; tree = OwnerBookingsScreen({ onOpenValidate: h.validate }); h.effects.splice(0).forEach(fn => fn()); }
function nodes(node = tree): any[] { if (!node || typeof node !== "object") return []; if (Array.isArray(node)) return node.flatMap(n => nodes(n)); if (typeof node.type === "function") return nodes(node.type(node.props)); return [node, ...nodes(node.props?.children ?? null)]; }
function control(label: string) { return nodes().find(n => n.props?.accessibilityLabel === label)?.props; }
async function settle() { render(); await new Promise(resolve => setImmediate(resolve)); render(); }
beforeEach(() => { h.states = []; h.refs = []; h.deps = []; h.effects = []; h.cleanups = []; h.load.mockReset(); h.checkout.mockReset(); h.validate.mockReset(); h.load.mockResolvedValue({ lanes: { recent: [{ id: 1, guestName: "Juma", status: "CHECKED_OUT", totalAmount: 2000 }], checkedIn: [{ id: 2, guestName: "Asha", status: "CHECKED_IN", ownerBaseAmount: 0 }], checkoutDue: [], checkedOut: [], all: [] }, errors: {} }); });
it("switches booking lanes without fetching them again", async () => {
  await settle(); control("View in-house bookings").onPress(); render();
  expect(control("View booking for Asha")).toBeTruthy();
  expect(control("View booking for Juma")).toBeUndefined();
  expect(h.load).toHaveBeenCalledTimes(1);
  expect(control("Check out Asha")).toBeTruthy();
});
it("keeps the check-in action connected and shows missing owner amounts honestly", async () => {
  await settle(); control("Check in a guest").onPress();
  expect(h.validate).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(nodes())).toContain("Not recorded");
  expect(JSON.stringify(nodes())).not.toContain("TSh 2,000");
});
it("shows an unavailable lane as an error instead of an empty list", async () => {
  h.load.mockResolvedValue({ lanes: { recent: null, checkedIn: [], checkoutDue: [], checkedOut: [], all: [] }, errors: { recent: "Offline" } });
  await settle(); expect(nodes().find(n => n.type === "StateView")?.props.title).toBe("Bookings are unavailable");
});

it("requires rating and consent before sending checkout for the selected guest", async () => {
  await settle(); control("View in-house bookings").onPress(); render(); control("Check out Asha").onPress(); render();
  expect(nodes().find(n => n.type === "AppButton" && n.props.title === "Confirm").props.disabled).toBe(true);
  control("Rate guest 4 of 5 stars").onPress(); render();
  nodes().find(n => n.type === "Pressable" && n.props.accessibilityRole === "checkbox").props.onPress(); render();
  const confirm = nodes().find(n => n.type === "AppButton" && n.props.title === "Confirm");
  expect(confirm.props.disabled).toBe(false); await confirm.props.onPress(); render();
  expect(h.checkout).toHaveBeenCalledExactlyOnceWith({ token: "session", bookingId: 2, rating: 4, feedback: "" });
});
