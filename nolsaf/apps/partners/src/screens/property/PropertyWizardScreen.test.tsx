import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ states: [] as any[], setters: [] as any[], refs: [] as any[], deps: [] as any[], effects: [] as any[], cleanups: [] as any[], si: 0, ri: 0, ei: 0, api: vi.fn(), open: vi.fn(), appState: null as any, upload: vi.fn(), alert: vi.fn(), store: vi.fn(), load: vi.fn(), clear: vi.fn(), auth: { token: "session", user: { id: 7 } } }));
vi.mock("react", () => ({
 useState: (initial: any) => { const i = h.si++; if (!(i in h.states)) h.states[i] = typeof initial === "function" ? initial() : initial; h.setters[i] ??= (v: any) => { h.states[i] = typeof v === "function" ? v(h.states[i]) : v; }; return [h.states[i], h.setters[i]]; },
 useRef: (initial: any) => h.refs[h.ri++] ??= { current: initial }, useCallback: (fn: any) => fn,
 useEffect: (fn: any, deps: any[]) => { const i = h.ei++, old = h.deps[i]; if (!old || deps.some((d,n) => d !== old[n])) { h.deps[i] = deps; h.effects.push(() => { h.cleanups[i]?.(); h.cleanups[i] = fn(); }); } }
}));
vi.mock("react/jsx-runtime", () => ({ jsx: (type: any, props: any) => ({type, props}), jsxs: (type: any, props: any) => ({type, props}), Fragment: "Fragment" }));
vi.mock("@nolsaf/native-ui", () => ({ AppButton: "AppButton", AppInput: "AppInput", AppText: "AppText", colors: { brand: {}, accent: {} }, spacing: {}, radius: {}, apiRequest: h.api, apiUploadFile: h.upload, getErrorMessage: (e: any) => e.message }));
vi.mock("react-native", () => ({ ActivityIndicator: "ActivityIndicator", Modal: "Modal", FlatList: "FlatList", ScrollView: "ScrollView", KeyboardAvoidingView: "KeyboardAvoidingView", Pressable: "Pressable", Switch: "Switch", TextInput: "TextInput", View: "View", Image: "Image", StyleSheet: {create: (s: any) => s}, Platform: {OS: "android"}, Dimensions: {get: () => ({width: 360})}, Alert: {alert: h.alert}, Linking: {openURL: h.open}, AppState: {addEventListener: (_event: string, listener: any) => { h.appState = listener; return {remove: vi.fn()}; }} }));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
vi.mock("expo-image-picker", () => ({}));
vi.mock("expo-location", () => ({}));
vi.mock("../../lib/env", () => ({ env: { apiUrl: "http://localhost:4000", webUrl: "" } }));
vi.mock("../../auth", () => ({ useAuth: () => h.auth }));
vi.mock("./propertyDraftStore", () => ({loadPropertyDraft: h.load, storePropertyDraft: h.store, clearPropertyDraft: h.clear}));
vi.mock("lucide-react-native", () => Object.fromEntries(["ExternalLink", "ArrowLeft", "Ban", "Banknote", "Bed", "BedDouble", "Bell", "Bike", "Building2", "Bus", "Car", "Check", "CheckSquare", "ChefHat", "ChevronDown", "ChevronRight", "Clock", "CreditCard", "Droplets", "Dumbbell", "Flame", "Fuel", "Grid3X3", "HeartPulse", "Home", "Layers", "MapPin", "Navigation2", "PawPrint", "PenLine", "Plane", "Plus", "RefreshCw", "Save", "Shield", "Shirt", "ShoppingBag", "Smartphone", "Square", "Star", "Store", "Tent", "Trash2", "TreePine", "Trophy", "Users", "Utensils", "Waves", "Wine", "X"].map(s => [s,s])));
import { SavedPropertyDraftPicker } from "./SavedPropertyDraftPicker";
import { PropertyWizardScreen } from "./PropertyWizardScreen";
import { BasicsStep } from "./steps/BasicsStep";
import { ListingSetupStep } from "./steps/ListingSetupStep";
import { RoomsStep } from "./steps/RoomsStep";
import { ServicesStep } from "./steps/ServicesStep";
import { TotalsStep } from "./steps/TotalsStep";
import { PhotosStep } from "./steps/PhotosStep";
import { EventHireStep } from "./steps/EventHireStep";
import { ReviewStep } from "./steps/ReviewStep";
import { MapPicker } from "./MapPicker";
import { freshPropertyDraft } from "./propertyContract";
let tree: any;
const close = vi.fn();
function resetHooks() { h.si = 0; h.ri = 0; h.ei = 0; }
function render(id?: number) { resetHooks(); tree = PropertyWizardScreen({visible: true, propertyId: id, onClose: close}); h.effects.splice(0).forEach(fn => fn()); return tree; }
function nodes(node = tree): any[] { if (!node || typeof node !== "object") return []; return [node, ...[node.props?.children].flat(Infinity).flatMap(c => c == null ? [] : nodes(c))]; }
function button(label: string) { const node = nodes().find(n => n.props?.accessibilityLabel === label || n.props?.title === label); if (!node) throw new Error(`Missing ${label}`); return node.props; }
async function settle(id?: number) { render(id); await new Promise(resolve => setImmediate(resolve)); return render(id); }
beforeEach(() => { vi.clearAllMocks(); h.states = []; h.setters = []; h.refs = []; h.effects = []; h.deps = []; h.cleanups = []; h.api.mockResolvedValue({items: []}); h.load.mockResolvedValue(null); h.store.mockResolvedValue(undefined); h.clear.mockResolvedValue(undefined); h.open.mockResolvedValue(undefined); });
describe("Property flow screens", () => {
 it("opens the new listing without requiring a configured native map", async () => { await settle(); expect(nodes().some(n => n.type === BasicsStep)).toBe(true); resetHooks(); expect(() => MapPicker({latitude: "", longitude: "", onChange: vi.fn()})).not.toThrow(); });
 it.each([BasicsStep, ListingSetupStep, RoomsStep, ServicesStep, TotalsStep, PhotosStep, EventHireStep, ReviewStep])("renders every property section with a fresh draft: %s", (Screen: any) => { resetHooks(); expect(() => Screen({draft: freshPropertyDraft(), setDraft: vi.fn(), onNext: vi.fn(), saving: false, savedId: 45, onJumpTo: vi.fn(), onSubmit: vi.fn()})).not.toThrow(); });
 it("preserves load failures as a retry screen and blocks saving over the listing", async () => { h.api.mockRejectedValue(new Error("Offline")); await settle(45); expect(JSON.stringify(tree)).toContain("Offline"); expect(button("Save property draft").disabled).toBe(true); expect(nodes().some(n => n.type === BasicsStep)).toBe(false); });
 it("serializes rapid saves so a new listing cannot be created twice", async () => { await settle(); h.setters[0]({...freshPropertyDraft(), title: "New place", type: "APARTMENT"}); render(); let finish!: (value: any) => void; h.api.mockReset().mockImplementation(() => new Promise(resolve => {finish = resolve;})); const save = button("Save property draft").onPress; save(); save(); expect(h.api).toHaveBeenCalledTimes(1); finish({id: 45}); await new Promise(resolve => setImmediate(resolve)); render(); h.api.mockResolvedValue({}); button("Save property draft").onPress(); await new Promise(resolve => setImmediate(resolve)); expect(h.api.mock.calls[1][0]).toBe("/api/owner/properties/45"); });
 it("keeps the latest visible form data when continuing to the next step", async () => { await settle(); const d = {...freshPropertyDraft(), title: "Apartment home", type: "APARTMENT", regionName: "ARUSHA", district: "ARUSHA", ward: "Test", street: "Test road", latitude: "-3", longitude: "36"}; h.setters[0](d); render(); h.api.mockReset().mockResolvedValue({id: 88}); const basics = nodes().find(n => n.type === BasicsStep); await basics.props.onNext(d); render(); expect(h.api.mock.calls[0][1].body.title).toBe("Apartment home"); expect(nodes().some(n => n.type === ListingSetupStep)).toBe(true); });
});

describe("Continue listing on web", () => {
 it("offers the web form immediately without creating an empty property", async () => { await settle(); h.api.mockClear(); button("Continue listing on web").onPress(); await new Promise(resolve => setImmediate(resolve)); expect(h.open).toHaveBeenCalledWith("http://10.0.2.2:3000/owner/properties/add"); expect(h.api).not.toHaveBeenCalled(); });
 it("saves the latest draft and opens that property's web editor", async () => { await settle(); const d = {...freshPropertyDraft(), title: "Apartment home", type: "APARTMENT"}; h.setters[0](d); render(); h.api.mockReset().mockResolvedValue({id: 92}); button("Continue listing on web").onPress(); await new Promise(resolve => setImmediate(resolve)); expect(h.api.mock.calls[0][1].body.title).toBe("Apartment home"); expect(h.open).toHaveBeenCalledWith("http://10.0.2.2:3000/owner/properties/add?id=92"); expect(h.store).toHaveBeenCalledWith(7, d, 1, 92); h.appState("background"); h.appState("active"); render(); await new Promise(resolve => setImmediate(resolve)); expect(h.api.mock.calls.some(call => call[0] === "/api/owner/properties/92" && !call[1].method)).toBe(true); });
 it("keeps the user in the app if saving the draft fails", async () => { await settle(); h.setters[0]({...freshPropertyDraft(), title: "Apartment home", type: "APARTMENT"}); render(); h.api.mockRejectedValue(new Error("Offline")); button("Continue listing on web").onPress(); await new Promise(resolve => setImmediate(resolve)); expect(h.open).not.toHaveBeenCalled(); expect(h.alert).toHaveBeenCalledWith("Could not open the web listing", "Offline"); });
 it("keeps incomplete basics locally and makes the new web listing behavior explicit", async () => { await settle(); const d = {...freshPropertyDraft(), title: "A"}; h.setters[0](d); render(); expect(JSON.stringify(tree)).toContain("Unfinished app details stay here"); h.api.mockClear(); button("Continue listing on web").onPress(); await new Promise(resolve => setImmediate(resolve)); expect(h.store).toHaveBeenCalledWith(7, d, 1, null); expect(h.api).not.toHaveBeenCalled(); expect(h.open).toHaveBeenCalledWith("http://10.0.2.2:3000/owner/properties/add"); });
});

describe("Saved listing choices", () => {
 it("shows one row for a device draft and its online copy, retaining the local edits", () => {
   const onLocal = vi.fn(); const onOnline = vi.fn();
   tree = SavedPropertyDraftPicker({ local: {version: 4, draft: {...freshPropertyDraft(), title: "NYAMGOMA HOTEL"}, step: 3, savedId: 92}, online: [{id: 92, title: "NYAMGOMA HOTEL"}], onLocal, onOnline, onNew: vi.fn(), onWeb: vi.fn(), disabled: false });
   const choices = nodes().filter(n => n.props?.accessibilityLabel?.startsWith("Continue NYAMGOMA"));
   expect(choices).toHaveLength(1); choices[0].props.onPress(); expect(onLocal).toHaveBeenCalledOnce(); expect(onOnline).not.toHaveBeenCalled(); expect(JSON.stringify(tree)).toContain("Online copy available");
 });
 it("keeps different properties with the same name distinct and opens the selected server draft", () => {
   const onOnline = vi.fn(); tree = SavedPropertyDraftPicker({local: {version: 4, draft: {...freshPropertyDraft(), title: "Same name"}, step: 1, savedId: 92}, online: [{id: 93, title: "Same name"}], onLocal: vi.fn(), onOnline, onNew: vi.fn(), onWeb: vi.fn(), disabled: false});
   expect(nodes().filter(n => n.props?.accessibilityLabel?.startsWith("Continue Same name"))).toHaveLength(2); button("Continue Same name saved online").onPress(); expect(onOnline).toHaveBeenCalledWith(93);
 });
});
