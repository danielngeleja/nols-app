import { resolveOperatorClaim, type OperatorClaimTarget } from "../operatorClaimLink";
import { SafeAreaView } from "react-native-safe-area-context";
import { OperatorRevenueOverview, type PayoutAccountState } from "./OperatorRevenueOverview";
import { balanceClaimStage, advanceClaimStage, tripMatchesClaimStage, type ClaimStage } from "../operatorClaimTracking";
import { ClaimTracking, ClaimStatusBadge, claimTrackingDate } from "./OperatorClaimTracking";
import { OperatorClaimSheet } from "./OperatorClaimSheet";
import { OwnerPayoutDestination } from "./OwnerPayoutDestination";
import { fetchOperatorTrackingSnapshot, submitOperatorClaim, type PayoutData, type OperatorDestination, type OperatorEarning, type ClaimKind, type Evidence } from "../operatorPayouts";
import { ArrowLeft, ReceiptText } from "lucide-react-native";
import { AppButton, AppText, colors, getErrorMessage } from "@nolsaf/native-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Pressable, StyleSheet, View, Modal, ScrollView } from "react-native";
import { useAuth } from "../auth";

type Data = PayoutData;
export function OperatorRevenueScreen({ refreshKey = 0, initialClaimTarget, onOpened }: { refreshKey?: number; initialClaimTarget?: OperatorClaimTarget; onOpened?: () => void } = {}) {
  const { token } = useAuth();
  const [data, setData] = useState<Data | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState<string | null>(null);
  const [destination, setDestination] = useState<OperatorDestination | null>(null), [destinationOpen, setDestinationOpen] = useState(false), [destinationBusy, setDestinationBusy] = useState(false);
  const [selected, setSelected] = useState<{ item: OperatorEarning; kind: ClaimKind } | null>(null), [notice, setNotice] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [accountState, setAccountState] = useState<PayoutAccountState>("checking");
  const lastRefresh = useRef(refreshKey);
  const opened = useRef(false), openedCallback = useRef(onOpened); openedCallback.current = onOpened;
  const focused = data && initialClaimTarget ? resolveOperatorClaim(data.items, initialClaimTarget) : null;
  const claimRows = initialClaimTarget ? focused ? [focused.item] : [] : data?.items || [];
  useEffect(() => { if (data && (!initialClaimTarget || focused) && !opened.current) { opened.current = true; openedCallback.current?.(); } }, [data, focused, initialClaimTarget]);
  const [filter, setFilter] = useState<ClaimStage | "ALL">("ALL"), [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const revision = useRef(0), writing = useRef(false), paused = useRef(false);
  paused.current = !!selected || destinationOpen;
  const load = useCallback(async (manual = false) => {
    if (!token || writing.current) return;
    const current = ++revision.current; setLoading(true); setError(null);
    try { const snapshot = await fetchOperatorTrackingSnapshot(token); if (current === revision.current) { setData(snapshot.data); setUpdatedAt(new Date().toISOString()); setDestination(snapshot.destination); setAccountState(snapshot.destinationError ? "unavailable" : snapshot.destination ? "ready" : "missing"); setError(snapshot.destinationError); if (snapshot.destinationError) setBlocked(true); else if (manual) setBlocked(false); } }
    catch (failure) { if (current === revision.current) { setBlocked(true); setAccountState("unavailable"); setError(getErrorMessage(failure, "Could not verify revenue and payout details.")); } throw failure; }
    finally { if (current === revision.current) setLoading(false); }
  }, [token]);
  useEffect(() => { setData(null); setUpdatedAt(null); setFilter("ALL"); setDestination(null); setAccountState("checking"); setSelected(null); setBlocked(true); void load(true).catch(() => {}); const refresh = () => { if (!paused.current) void load().catch(() => {}); }; const sub = AppState.addEventListener("change", state => { if (state === "active") refresh(); }); const timer = setInterval(() => { if (AppState.currentState === "active") refresh(); }, 30000); return () => { ++revision.current; sub.remove(); clearInterval(timer); }; }, [load]);
  useEffect(() => { if (lastRefresh.current !== refreshKey) { lastRefresh.current = refreshKey; void load(true).catch(() => {}); } }, [refreshKey, load]);
  async function send(amount: number | null, evidence: Evidence[]) {
    if (!token || !selected || !destination || blocked || writing.current) throw new Error("Close and refresh the tracker before submitting.");
    writing.current = true; setNotice("");
    const current = ++revision.current;
    let accepted = false;
    try { const acknowledgment = await submitOperatorClaim(token, selected.item, selected.kind, amount, evidence, destination, true); accepted = true;
      const snapshot = await fetchOperatorTrackingSnapshot(token);
      const fresh = snapshot.data, payee = snapshot.destination;
      const tracked = fresh.items.find(row => row.bookingCode === selected.item.bookingCode);
      if (!tracked || (selected.kind === "balance" ? !tracked.payoutRequestedAt : !tracked.advance?.claims.some(claim => claim.id === acknowledgment.advance?.id))) throw new Error("Claim accepted, but its tracking record is not available yet. Close and refresh before making another request.");
      if (current === revision.current) { setData(fresh); setUpdatedAt(new Date().toISOString()); setDestination(payee); setAccountState(snapshot.destinationError ? "unavailable" : payee ? "ready" : "missing"); setError(snapshot.destinationError); if (snapshot.destinationError) setBlocked(true); setSelected(null); setNotice("Claim received. Your tracker now shows the latest server status."); }
    } catch (failure) { if (current === revision.current) { setBlocked(true); setError(accepted ? "Your claim was accepted, but tracking could not refresh. Refresh before making another request." : "Submission was not confirmed. Refresh the tracker before trying again."); } throw failure;
    } finally { writing.current = false; }
  }
  return <View style={{ gap: 12 }}>
    <OperatorRevenueOverview data={data} destination={destination} accountState={accountState} loading={loading} onAccount={() => setDestinationOpen(true)} onRetry={() => void load(true).catch(() => {})} />
    {notice ? <AppText accessibilityRole="alert" style={{ color: colors.primary }}>{notice}</AppText> : null}
    {blocked && data && !error && !loading ? <AppText variant="caption" tone="muted">Refresh to verify current eligibility and your payout destination before making a claim.</AppText> : null}
    <View style={{ paddingTop: 8, gap: 12 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 }}><View style={{ gap: 4 }}><AppText weight="bold" style={{ fontSize: 18, color: "#2A4B35" }}>Claims by trip</AppText><AppText variant="caption" style={{ fontSize: 10, color: "#809077" }}>Balances and advances</AppText></View>{loading ? <ActivityIndicator size="small" color="#7D995E" /> : updatedAt ? <AppText variant="caption" accessibilityLabel={`Last synced ${claimTrackingDate(updatedAt)}`} style={{ fontSize: 10, color: "#8B9B80" }}>Synced {new Date(updatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dar_es_Salaam" })}</AppText> : null}</View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ borderBottomWidth: 1, borderBottomColor: "#DFE7DA" }} contentContainerStyle={{ gap: 18 }}>{([ ["ALL", "All"], ["REQUESTED", "Requested"], ["VERIFIED", "Verified"], ["APPROVED", "Approved"], ["REJECTED", "Rejected"], ["PAID", "Paid"] ] as const).map(([stage,label]) => { const active = filter === stage; const total = data ? data.items.filter(item => stage === "ALL" || tripMatchesClaimStage(item, stage)).length : null; return <Pressable key={stage} accessibilityRole="tab" accessibilityState={{ selected: active }} onPress={() => setFilter(stage)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 12, paddingTop: 5, borderBottomWidth: 2, borderBottomColor: active ? "#486E3C" : "transparent" }}><AppText variant="caption" weight={active ? "bold" : "regular"} style={{ color: active ? "#3E6437" : "#6F805F", fontSize: 12 }}>{label}</AppText><View style={{ paddingHorizontal: 5, paddingVertical: 2, minWidth: 19, alignItems: "center", backgroundColor: active ? "#DFE9D3" : "#EDF1E6", borderRadius: 4 }}><AppText variant="caption" style={{ color: active ? "#63854C" : "#77876A", fontSize: 10 }}>{total ?? "—"}</AppText></View></Pressable>; })}</ScrollView>
    </View>
    {data && data.items.length > 0 && filter !== "ALL" && !data.items.some(item => tripMatchesClaimStage(item, filter)) ? <View style={styles.card}><AppText variant="bodySmall">No trips match this claim status.</AppText></View> : null}
    {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
    {data?.items.length === 0 ? <View style={{ padding: 19, paddingVertical: 24, gap: 13, backgroundColor: "#EDF2E9", borderRadius: 7 }}><View style={{ flexDirection: "row", gap: 13, alignItems: "center" }}><View style={{ width: 45, height: 49, borderRadius: 7, backgroundColor: "#E0EAD5", alignItems: "center", justifyContent: "center" }}><ReceiptText size={24} color="#8EA474" /></View><View style={{ flex: 1, gap: 6 }}><AppText variant="bodySmall" weight="bold" style={{ color: "#5A7549" }}>No payout records yet</AppText><AppText variant="caption" style={{ color: "#6E815E", lineHeight: 20 }}>Paid tour bookings and their claim updates will appear here.</AppText></View></View></View> : null}
    {initialClaimTarget && data && !focused ? <AppText tone="danger">This notification’s claim could not be matched to your current payout records.</AppText> : null}
    {initialClaimTarget && focused ? <AppText variant="bodySmall" weight="bold">Booking {focused.item.bookingCode}</AppText> : null}
    {claimRows.filter(item => filter === "ALL" || tripMatchesClaimStage(item, filter)).map(item => <View key={String(item.id)} style={styles.card}>
      <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}><View style={{ width: 35, height: 41, borderRadius: 5, backgroundColor: "#EDF2E7", alignItems: "center", justifyContent: "center" }}><ReceiptText size={18} color="#8AA16F" /></View><View style={{ flex: 1, gap: 4 }}>{item.bookingCode ? <AppText variant="caption" style={{ color: "#8E9F7D", fontSize: 10 }}>{item.bookingCode}</AppText> : null}<AppText variant="bodySmall" weight="bold" style={{ color: "#49633B", lineHeight: 22 }}>{typeof item.title === "string" ? item.title : "Tour earning"}</AppText></View></View>
      <Row label="Tour status" value={status(item.status)} /><ClaimTracking stage={balanceClaimStage(item)} status={item.payoutStatus} requestedAt={item.payoutRequestedAt} approvedAt={item.payoutApprovedAt} paidAt={item.payoutPaidAt} />
      <View style={{ flexDirection: "row", padding: 12, backgroundColor: "#F0F4EB", borderRadius: 5, gap: 14 }}><View style={{ flex: 1, gap: 5 }}><AppText variant="caption" style={{ color: "#94A282", fontSize: 10 }}>Operator share</AppText><AppText variant="bodySmall" weight="bold" style={{ color: "#6A8553" }}>{money(item.agentEarning,item.currency)}</AppText></View><View style={{ width: 1, backgroundColor: "#DEE7D5" }} /><View style={{ flex: 1, gap: 5 }}><AppText variant="caption" style={{ color: "#94A282", fontSize: 10 }}>Balance to you</AppText><AppText variant="bodySmall" weight="bold" style={{ color: "#4D7439" }}>{money(item.balanceToYou,item.currency)}</AppText></View></View>
      {typeof item.recoveryDeduction === "number" && item.recoveryDeduction > 0 ? <Row label={item.recoveryDeductionExact ? "Recovery deduction" : "Estimated recovery deduction"} value={money(item.recoveryDeduction, item.currency)} /> : null}
      {item.claimEligibility ? <Row label="Balance claim" value={item.claimEligibility.ok === true ? "Eligible" : typeof item.claimEligibility.reason === "string" ? status(item.claimEligibility.reason) : "Not eligible"} /> : null}
      {item.claimEligibility?.availableAt ? <Row label="Available from" value={date(item.claimEligibility.availableAt)} /> : null}
      {item.claimEligibility?.ok && !item.payoutRequestedAt && !item.payoutApprovedAt && !item.payoutPaidAt && !["REQUESTED", "CLAIMED", "VERIFIED", "APPROVED", "PAID", "DISBURSED", "REJECTED"].includes(String(item.payoutStatus).toUpperCase()) ? <AppButton title="Claim final balance" disabled={blocked || loading || !destination || item.advance?.inFlight !== 0} onPress={() => setSelected({ item, kind: "balance" })} /> : null}
      {item.advance?.offer?.ok && item.advance.inFlight === 0 ? <AppButton title="Request advance" disabled={blocked || loading || !destination} onPress={() => setSelected({ item, kind: "advance" })} /> : null}
      {item.advance?.offer && !item.advance.offer.ok && item.advance.offer.reason ? <Row label="Advance eligibility" value={status(item.advance.offer.reason)} /> : null}
      {item.advance?.offer?.opensAt ? <Row label="Advance window" value={date(item.advance.offer.opensAt)} /> : null}
      {Array.isArray(item.advance?.claims) ? item.advance.claims.map((claim) => <View key={String(claim.id)} style={styles.claim}><View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><AppText variant="caption" weight="bold">Advance claim #{claim.id}</AppText><ClaimStatusBadge stage={advanceClaimStage(claim.status)} status={claim.status} /></View><Row label="Amount" value={money(claim.amount, item.currency)} />{claim.createdAt ? <Row label="Requested" value={claimTrackingDate(claim.createdAt)} /> : null}{typeof claim.reason === "string" && claim.reason ? <AppText variant="caption" tone={advanceClaimStage(claim.status) === "REJECTED" ? "danger" : "muted"}>{claim.reason}</AppText> : null}</View>) : null}
    </View>)}
    {token && selected && destination ? <OperatorClaimSheet key={`${selected.item.bookingCode}:${selected.kind}`} token={token} item={selected.item} kind={selected.kind} destination={destination} onClose={() => { if (!writing.current) setSelected(null); }} onSubmit={send} /> : null}
    <Modal visible={destinationOpen} animationType="slide" onRequestClose={() => { if (!destinationBusy) setDestinationOpen(false); }}><SafeAreaView style={{ flex: 1, backgroundColor: "#F7F9F4" }}><View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingBottom: 12, gap: 11, borderBottomWidth: 1, borderBottomColor: "#E1E8DB" }}><Pressable accessibilityRole="button" accessibilityLabel="Back to payouts" disabled={destinationBusy} onPress={() => setDestinationOpen(false)} style={{ width: 42, height: 42, alignItems: "center", justifyContent: "center" }}><ArrowLeft size={22} color="#527244" /></Pressable><View style={{ flex: 1, gap: 3 }}><AppText weight="bold" style={{ fontSize: 22, color: "#345338" }}>Payout account</AppText><AppText variant="caption" style={{ fontSize: 11, color: "#829474" }}>Bank & mobile money</AppText></View></View><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 16 }}>{token ? <OwnerPayoutDestination token={token} current={destination ? `${destination.provider} · ${destination.accountNumber}` : null} previous={[]} usableFrom="" unavailable={accountState === "unavailable"} onReload={async () => { await load(true); }} onSecurityError={() => false} onWorking={setDestinationBusy} /> : null}</ScrollView></SafeAreaView></Modal>
  </View>;
}
function money(value: unknown, currency: unknown) { return typeof value === "number" && Number.isFinite(value) && typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? `${currency} ${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(value)}` : "—"; }
function status(value: unknown) { return typeof value === "string" && value.trim() ? value.replace(/_/g, " ").toLowerCase() : "Not returned"; }
function date(value: unknown) { const d = typeof value === "string" ? new Date(value) : null; return d && Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Dar_es_Salaam" }).format(d) : "Date unavailable"; }
function Row({ label, value }: { label: string; value: string }) { return <View style={styles.row}><AppText variant="caption" tone="muted" style={{ flex: 1 }}>{label}</AppText><AppText variant="bodySmall" style={{ flex: 1, textAlign: "right" }}>{value}</AppText></View>; }
const styles = StyleSheet.create({ card: { borderRadius: 7, borderWidth: 1, borderColor: "#DFE8E2", backgroundColor: "#FFFFFF", padding: 14, gap: 10 }, row: { flexDirection: "row", gap: 12, alignItems: "flex-start" }, claim: { padding: 12, borderRadius: 5, gap: 8, backgroundColor: "#F2F6F3" } });
