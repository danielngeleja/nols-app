import { expect, it, vi } from "vitest";
vi.mock("react/jsx-runtime", () => ({ jsx: (type: unknown, props: unknown) => ({ type, props }), jsxs: (type: unknown, props: unknown) => ({ type, props }) }));
vi.mock("react-native", () => ({ Pressable: "Pressable", View: "View" }));
vi.mock("@nolsaf/native-ui", () => ({ AppText: "AppText", MiniTrendChart: "MiniTrendChart", apiRequest: vi.fn() }));
vi.mock("lucide-react-native", () => ({ TrendingUp: "TrendingUp", ArrowUpRight: "ArrowUpRight", ArrowDownRight: "ArrowDownRight" }));
import { PackageQuickStats } from "./OperatorPackageInsights";
import type { PackagePerformance } from "../operatorPackagePerformance";
function content(node: any): string { if (typeof node === "string" || typeof node === "number") return String(node); if (Array.isArray(node)) return node.map(content).join(" "); return node?.props ? content(node.props.children) : ""; }
const empty = { key: "safari", bookingsReceived: 0, revenue: [], recentBookings: 0, changePercent: null, days: Array.from({ length: 14 }, (_,i) => ({ date: `2026-12-${String(i+1).padStart(2,"0")}`, bookings: 0, revenue: [] })) } as unknown as PackagePerformance;
it("always renders booking figures and readable empty-state text for an actual zero result", () => { const view = PackageQuickStats({ stats: empty, unavailable: false }); expect(content(view)).toContain("Bookings"); expect(content(view)).toContain("0"); expect(content(view)).toContain("No earnings yet"); expect(content(view)).toContain("No bookings in this period"); expect(view.props.collapsable).toBe(false); });
it("keeps loading and unavailable labels visible without financial placeholders becoming fake zeroes", () => { expect(content(PackageQuickStats({ unavailable: false }))).toContain("Loading insights"); expect(content(PackageQuickStats({ unavailable: true }))).toContain("Insights unavailable"); });
it("renders the actual non-zero revenue and bookings", () => { const view = PackageQuickStats({ stats: { ...empty, bookingsReceived: 7, revenue: [{ currency: "USD", amount: 1250 }], recentBookings: 1, days: empty.days.map((day,i) => ({ ...day, bookings: i === 13 ? 1 : 0 })) }, unavailable: false }); expect(content(view)).toContain("USD"); expect(content(view)).toContain("1,250"); expect(content(view)).toContain("7"); expect(content(view)).not.toContain("No earnings yet"); });
