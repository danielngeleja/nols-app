import { OperatorSupportThread } from "./OperatorSupportThread";
import { AppButton, AppText, apiRequest, getErrorMessage } from "@nolsaf/native-ui";
import { ArrowLeft } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAuth } from "../auth";
import { fetchOperatorProfile, type OperatorProfile } from "../operatorHome";
import type { OperatorWorkspaceTarget } from "../operatorNotificationLinks";
import { OperatorAgreementBlocks } from "./OperatorAgreementBlocks";
import { OperatorCompanyOverview } from "./OperatorCompanyOverview";
import { OperatorPackagesScreen } from "./OperatorPackagesScreen";
import { OperatorRevenueScreen } from "./OperatorRevenueScreen";
import { OwnerSecuritySheet } from "./OwnerSecuritySheet";
import { openOperatorWeb } from "../operatorWeb";
const titles = { agreement: "Partnership agreement", company: "Company details", documents: "Company verification", packages: "Tour packages", security: "Account security", support: "Support request", revenue: "Revenue & claims" };
export function OperatorInboxWorkspace({ target, onBack, onOpened }: { target: OperatorWorkspaceTarget; onBack: () => void; onOpened: () => void }) {
  const { token } = useAuth();
  const [profile, setProfile] = useState<OperatorProfile | null>(null), [agreement, setAgreement] = useState<{ contract: { title: string; content: string }; workflow: Record<string, unknown> } | null>(null), [error, setError] = useState<string | null>(null), [loading, setLoading] = useState(true);
  const revision = useRef(0), opened = useRef(false), callback = useRef(onOpened); callback.current = onOpened;
  const ready = useCallback(() => { if (!opened.current) { opened.current = true; callback.current(); } }, []);
  const load = useCallback(async () => { if (!token || target.section === "support") return; const current = ++revision.current; setLoading(true); setError(null); try { const data = await fetchOperatorProfile(token); if (current !== revision.current) return; setProfile(data); if (target.section === "documents" && target.companyDocumentId) { const proof = Object.values((data.operatorProfile?.documentProofs as Record<string, any>) || {}).find(value => Number(value.id) === target.companyDocumentId); if (!proof) throw new Error("This document is no longer in the current company verification records. No other document was opened."); } if (target.section === "agreement") { const response = await apiRequest<{ ok: boolean; contract: { title: string; content: string }; workflow: Record<string, unknown> }>("/api/agent/contract", { token }); if (current !== revision.current) return; if (!response?.ok || !response.contract?.content || !response.workflow) throw new Error("The agreement could not be verified."); setAgreement(response); } if (!["packages", "revenue"].includes(target.section)) ready(); } catch (failure) { if (current === revision.current) setError(getErrorMessage(failure, "This workspace could not load.")); } finally { if (current === revision.current) setLoading(false); } }, [token, target.section, ready]);
  useEffect(() => { opened.current = false; setProfile(null); setAgreement(null); void load(); return () => { ++revision.current; }; }, [load]);
  const company = profile?.operatorProfile || {}, proofs = company.documentProofs && typeof company.documentProofs === "object" ? company.documentProofs as Record<string, any> : {};
  if (target.section === "support" && target.supportRequestId) return <OperatorSupportThread requestId={target.supportRequestId} onBack={onBack} onOpened={ready} />;
  return <SafeAreaView style={{ flex: 1, backgroundColor: "#F6F9F3" }}><View style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 10, backgroundColor: "#FFFFFF" }}><Pressable accessibilityRole="button" accessibilityLabel="Back to tour notifications" onPress={onBack} style={{ width: 42, height: 42, alignItems: "center", justifyContent: "center" }}><ArrowLeft size={21} color="#365D43" /></Pressable><AppText weight="bold" style={{ fontSize: 18, color: "#31583F", flex: 1 }}>{titles[target.section]}</AppText></View><ScrollView contentContainerStyle={{ padding: 15, gap: 14, paddingBottom: 30 }}>{loading ? <ActivityIndicator color="#2D7E61" /> : null}{error ? <><AppText tone="danger">{error}</AppText><AppButton title="Retry workspace" onPress={() => void load()} /></> : null}
    {profile && target.section === "company" ? <OperatorCompanyOverview profile={company} /> : null}
    {agreement && target.section === "agreement" ? <OperatorAgreementBlocks agreement={agreement} /> : null}
    {profile && target.section === "documents" ? <><AppText variant="bodySmall" tone="muted">The latest company document decisions from NoLSAF.</AppText>{Object.entries(proofs).filter(([, proof]) => !target.companyDocumentId || Number(proof.id) === target.companyDocumentId).map(([key, proof]) => <View key={key} style={{ padding: 13, backgroundColor: "#FFFFFF", gap: 6, borderBottomWidth: 1, borderBottomColor: "#DEE8D6" }}><AppText weight="semiBold">{({ brela: "Business registration", tin: "Tax certificate", license: "Tourism licence", business: "Business licence", nationalId: "Identity document" } as Record<string, string>)[key] || key}</AppText><AppText variant="bodySmall" tone="muted">{typeof proof.status === "string" ? proof.status.replace(/_/g, " ") : "Review status unavailable"}</AppText>{typeof proof.reason === "string" ? <AppText variant="bodySmall">{proof.reason}</AppText> : null}</View>)}{!Object.keys(proofs).length ? <AppText>No company verification records were returned.</AppText> : null}<AppButton title="Manage company documents" variant="secondary" onPress={() => void openOperatorWeb("documents")} /></> : null}
    {profile && target.section === "packages" ? <OperatorPackagesScreen profile={profile} loading={loading} onReload={() => void load()} initialPackageKey={target.packageKey} onOpened={ready} /> : null}
    {profile && target.section === "revenue" ? <OperatorRevenueScreen initialClaimTarget={target.claimTarget} onOpened={ready} /> : null}
  </ScrollView>{profile && target.section === "security" ? <OwnerSecuritySheet visible initialMode={target.securityMode} onClose={onBack} /> : null}</SafeAreaView>;
}
