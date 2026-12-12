import { expect, it, vi } from "vitest";
vi.mock("react", () => ({ useState: () => [false, vi.fn()] }));
vi.mock("react/jsx-runtime", () => ({ jsx: (type: unknown, props: unknown) => ({ type, props }), jsxs: (type: unknown, props: unknown) => ({ type, props }) }));
vi.mock("react-native", () => ({ View: "View", Pressable: "Pressable" }));
vi.mock("@nolsaf/native-ui", () => ({ AppText: "AppText" }));
vi.mock("lucide-react-native", () => Object.fromEntries(["Award","Check","ChevronDown","Circle","Clock3","MessageSquare","Route","ShieldCheck","Star","Users"].map(name => [name,name])));
vi.mock("./OperatorLevelGuide",()=>({OperatorLevelGuide:"OperatorLevelGuide"}));
import { OperatorPartnershipOverview } from "./OperatorPartnershipOverview";
function content(node: any): string { if (typeof node === "string" || typeof node === "number") return String(node); if (Array.isArray(node)) return node.map(content).join(" "); return node?.props ? `${node.props.label || ""} ${content(node.props.children)}` : ""; }
it("keeps tour performance visible without resurfacing retired assignment or job fields", () => {
  const tree = OperatorPartnershipOverview({ profile: { status: "ACTIVE", level: "BRONZE", completedTrips: 2, performanceMetrics: { totalReviews: 0 }, currentActiveRequests: 8, maxActiveRequests: 10, isAvailable: true, employmentTitle: "Legacy assignment worker", employmentType: "Old assignment contract", educationLevel: "Certificate" } });
  expect(content(tree)).toContain("Completed tours"); expect(content(tree)).toContain("Guest rating"); expect(content(tree)).toContain("BRONZE"); expect(content(tree)).not.toContain("Certificate");
  expect(content(tree)).not.toMatch(/assignment|active requests|request capacity|partnership title|partnership type|Legacy assignment worker|Old assignment contract|Partner profile|Education|Years of experience|Professional introduction/i);
});
