import { AppText } from "@nolsaf/native-ui";
import { View } from "react-native";
import { claimStageLabel, type ClaimStage } from "../operatorClaimTracking";
const tones: Record<ClaimStage, { bg: string; ink: string }> = { NEW: { bg: "#EFF3F2", ink: "#526660" }, REQUESTED: { bg: "#FFF2D9", ink: "#86520B" }, VERIFIED: { bg: "#E7F1FB", ink: "#235F91" }, APPROVED: { bg: "#E5F1EF", ink: "#00675E" }, REJECTED: { bg: "#FDEBEC", ink: "#AF293B" }, PAID: { bg: "#E5F3E7", ink: "#27743A" }, OTHER: { bg: "#EFF3F2", ink: "#526660" } };
export function ClaimStatusBadge({ stage, status }: { stage: ClaimStage; status?: string | null }) { const tone = tones[stage]; return <View style={{ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 5, backgroundColor: tone.bg }}><AppText variant="caption" weight="bold" style={{ color: tone.ink }}>{claimStageLabel(stage, status)}</AppText></View>; }
export function ClaimTracking({ stage, status, requestedAt, approvedAt, paidAt }: { stage: ClaimStage; status?: string | null; requestedAt?: string | null; approvedAt?: string | null; paidAt?: string | null }) {
  return <View style={{ gap: 9, paddingVertical: 12, borderTopWidth: 1, borderTopColor: "#DFE8E2" }}><View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><AppText variant="bodySmall" weight="bold">Final balance</AppText><ClaimStatusBadge stage={stage} status={status} /></View>
    {stage === "NEW" ? <AppText variant="caption" tone="muted">No balance claim has been submitted.</AppText> : null}
    {stage === "APPROVED" ? <AppText variant="caption" tone="muted">Approved by finance. Payment has not been recorded yet.</AppText> : null}
    {stage === "REJECTED" ? <AppText variant="caption" tone="danger">This claim was rejected. Contact support if you need clarification.</AppText> : null}
    {[["Requested", requestedAt], ["Approved", approvedAt], ["Paid", paidAt]].filter(([,date]) => !!date).map(([label,date]) => <View key={label} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}><AppText variant="caption" tone="muted">{label}</AppText><AppText variant="caption">{claimTrackingDate(date)}</AppText></View>)}
  </View>;
}
export function claimTrackingDate(value: unknown) { const d = typeof value === "string" ? new Date(value) : null; return d && Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" }).format(d) + " EAT" : "Date unavailable"; }
