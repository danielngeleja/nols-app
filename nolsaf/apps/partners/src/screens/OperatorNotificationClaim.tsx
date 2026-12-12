import { AppButton, AppText, colors, getErrorMessage } from "@nolsaf/native-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, ScrollView, View } from "react-native";
import { useAuth } from "../auth";
import { fetchOperatorPayouts, type PayoutData } from "../operatorPayouts";
import { resolveOperatorClaim, type OperatorClaimTarget } from "../operatorClaimLink";
import { advanceClaimStage, balanceClaimStage } from "../operatorClaimTracking";
import { ClaimStatusBadge, ClaimTracking, claimTrackingDate } from "./OperatorClaimTracking";
import { payoutMoney } from "./OperatorClaimSheet";
export function OperatorNotificationClaim({ target, onBack, onOpened, onManage }: { target: OperatorClaimTarget; onBack: () => void; onOpened?: () => void; onManage?: () => void }) {
  const { token } = useAuth();
  const [data, setData] = useState<PayoutData | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true), [synced, setSynced] = useState<string | null>(null);
  const revision = useRef(0), opened = useRef(false), openedCallback = useRef(onOpened); openedCallback.current = onOpened;
  const load = useCallback(async () => { if (!token) return; const rev = ++revision.current; setLoading(true); setError(""); try { const next = await fetchOperatorPayouts(token); if (rev === revision.current) { setData(next); setSynced(new Date().toISOString()); } } catch (e) { if (rev === revision.current) setError(getErrorMessage(e, "Could not refresh this claim.")); } finally { if (rev === revision.current) setLoading(false); } }, [token]);
  useEffect(() => { opened.current = false; setData(null); setSynced(null); void load(); const sub = AppState.addEventListener("change", s => { if (s === "active") void load(); }); const timer = setInterval(() => { if (AppState.currentState === "active") void load(); }, 30000); return () => { ++revision.current; sub.remove(); clearInterval(timer); }; }, [load, target]);
  const resolved = data ? resolveOperatorClaim(data.items, target) : null;
  useEffect(() => { if (resolved && !opened.current) { opened.current = true; openedCallback.current?.(); } }, [resolved]);
  return <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 40, gap: 16 }}><AppButton title="Back to notification" onPress={onBack} /><View style={{ backgroundColor: "#092B24", padding: 20, borderRadius: 8, gap: 8 }}><AppText variant="caption" style={{ color: "#A8CDC1" }}>PAYOUT CLAIM TRACKING</AppText><AppText variant="headline" weight="bold" style={{ color: "#FFFFFF" }}>{target.kind === "advance" ? "Trip advance" : "Final balance"}</AppText><AppText variant="caption" style={{ color: "#A8CDC1" }}>The latest record from your payout account</AppText></View>
    <AppButton title="Refresh claim" disabled={loading} onPress={() => void load()} />{loading ? <ActivityIndicator color={colors.primary} /> : null}{synced ? <AppText variant="caption" tone="muted">Last synced {claimTrackingDate(synced)}</AppText> : null}{error ? <AppText accessibilityRole="alert" tone="danger">{error}{data ? " Showing the last loaded record." : ""}</AppText> : null}
    {data && !resolved ? <View style={{ padding: 16, gap: 10, backgroundColor: "#FFF2D9", borderRadius: 8 }}><AppText weight="bold">This claim could not be matched</AppText><AppText variant="bodySmall">It may no longer be available in your payout records, or this earlier update may have incomplete details. Refresh or contact support with the notification details.</AppText></View> : null}
    {resolved ? <>{onManage ? <AppButton title="Manage this booking’s claims" variant="secondary" onPress={onManage} /> : null}<AppText weight="bold">{resolved.item.title}</AppText><AppText tone="muted">{resolved.item.bookingCode}</AppText>
      {target.kind === "balance" ? <View style={{ gap: 12 }}><ClaimTracking stage={balanceClaimStage(resolved.item)} status={resolved.item.payoutStatus} requestedAt={resolved.item.payoutRequestedAt} approvedAt={resolved.item.payoutApprovedAt} paidAt={resolved.item.payoutPaidAt} /><AppText>Operator share: {payoutMoney(resolved.item.agentEarning, resolved.item.currency)}</AppText><AppText>Advances paid: {payoutMoney(resolved.item.advance?.paid, resolved.item.currency)}</AppText><AppText>Recovery deduction: {payoutMoney(resolved.item.recoveryDeduction, resolved.item.currency)}</AppText><AppText weight="bold">Balance to you: {payoutMoney(resolved.item.balanceToYou, resolved.item.currency)}</AppText></View> : <>
        {!target.advanceId ? <AppText variant="caption" tone="muted">This earlier update identifies the booking only. Review its advance claims below.</AppText> : null}
        {resolved.claims.length === 0 ? <AppText variant="bodySmall">No advance claims were returned for this booking.</AppText> : null}
        {resolved.claims.map(claim => <View key={claim.id} style={{ padding: 16, gap: 12, backgroundColor: "#F1F6F3", borderRadius: 8, borderWidth: 1, borderColor: "#CDDAD3" }}><AppText weight="bold">Advance claim #{claim.id}</AppText><ClaimStatusBadge stage={advanceClaimStage(claim.status)} status={claim.status} /><AppText weight="bold">{payoutMoney(claim.amount, resolved.item.currency)}</AppText><AppText variant="caption" tone="muted">Requested {claimTrackingDate(claim.createdAt)}</AppText>{claim.reason ? <AppText variant="bodySmall" tone={advanceClaimStage(claim.status) === "REJECTED" ? "danger" : "muted"}>{claim.reason}</AppText> : null}</View>)}
      </>}
    </> : null}
  </ScrollView>;
}
