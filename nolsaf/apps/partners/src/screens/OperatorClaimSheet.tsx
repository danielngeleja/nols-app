import { AppButton, AppInput, AppText, apiRequest, colors, getErrorMessage } from "@nolsaf/native-ui";
import { useRef, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, View } from "react-native";
import { advanceMaximum, claimAmount, claimProblem, type ClaimKind, type Evidence, type OperatorDestination, type OperatorEarning } from "../operatorPayouts";
import { pickOperatorReceipt } from "../operatorClaimReceipts";
export const payoutMoney = (n: unknown, currency: unknown) => typeof n === "number" && Number.isFinite(n) && typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? `${currency} ${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 }).format(n)}` : "—";
type Receipt = { description: string; amount: string; evidenceUrl: string; name: string };
type Policy = { title: string; lastUpdated: string; sections: { title: string; paragraphs: string[] }[] };
export function OperatorClaimSheet({ token, item, kind, destination, onClose, onSubmit }: { token: string; item: OperatorEarning; kind: ClaimKind; destination: OperatorDestination; onClose: () => void; onSubmit: (amount: number | null, evidence: Evidence[]) => Promise<void> }) {
  const [amount, setAmount] = useState(""), [receipts, setReceipts] = useState<Receipt[]>([]), [consent, setConsent] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [policy, setPolicy] = useState<Policy | null>(null), [policyOpen, setPolicyOpen] = useState(false);
  const locked = useRef(false);
  const evidence = receipts.map(r => ({ description: r.description, amount: claimAmount(r.amount) ?? NaN, evidenceUrl: r.evidenceUrl }));
  const numeric = kind === "balance" ? item.balanceToYou : claimAmount(amount);
  const problem = claimProblem(item, kind, numeric, evidence, consent && !!policy, destination);
  async function readPolicy() {
    if (locked.current) return; locked.current = true; setBusy(true); setError("");
    try { const r = await apiRequest<{ ok: boolean; policy: Policy }>("/api/agent/payout-policy", { token }); if (!r.ok || !r.policy?.title || !Array.isArray(r.policy.sections) || !r.policy.sections.length || r.policy.sections.some(s => !s.title || !Array.isArray(s.paragraphs) || s.paragraphs.some(p => typeof p !== "string"))) throw new Error("The payout policy could not be loaded."); setPolicy(r.policy); setPolicyOpen(true); }
    catch (e) { setError(getErrorMessage(e, "Could not load policy.")); } finally { locked.current = false; setBusy(false); }
  }
  async function upload(index: number) {
    if (locked.current) return; locked.current = true; setBusy(true); setError("");
    try { const result = await pickOperatorReceipt(token); if (result) setReceipts(rows => rows.map((r, i) => i === index ? { ...r, evidenceUrl: result.url, name: result.name } : r)); }
    catch (e) { setError(getErrorMessage(e, "Could not upload receipt.")); } finally { locked.current = false; setBusy(false); }
  }
  function confirm() {
    if (locked.current || problem) return;
    locked.current = true; setBusy(true);
    Alert.alert("Confirm payout claim", `${payoutMoney(numeric, item.currency)}\n${destination.accountName}\n${destination.provider} ${destination.accountNumber}\n\nA claim cannot be withdrawn once sent. NoLSAF will pay it to your saved payout destination.`, [
      { text: "Cancel", style: "cancel", onPress: () => { locked.current = false; setBusy(false); } },
      { text: "Send claim", onPress: () => { void (async () => { try { await onSubmit(numeric, evidence); } catch (e) { setError(getErrorMessage(e, "Submission could not be confirmed. Close and refresh the tracker before trying again.")); setConsent(false); } finally { locked.current = false; setBusy(false); } })(); } },
    ], { cancelable: false });
  }
  return <Modal visible animationType="slide" onRequestClose={() => { if (!locked.current) onClose(); }}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 22, paddingTop: 54, paddingBottom: 45, gap: 16, backgroundColor: "#F5F8F6" }}>
    <AppButton title="Close" disabled={busy} onPress={onClose} />
    <AppText variant="headline" weight="bold">{kind === "balance" ? "Claim final balance" : "Request a trip advance"}</AppText><AppText weight="bold">{item.title}</AppText><AppText tone="muted">{item.bookingCode}</AppText>
    <View style={{ padding: 16, backgroundColor: "#E5EFEB", borderRadius: 8, gap: 6 }}><AppText variant="caption">VERIFIED PAYOUT DESTINATION</AppText><AppText weight="bold">{destination.accountName}</AppText><AppText>{destination.provider} · {destination.accountNumber}</AppText></View>
    {kind === "balance" ? <View style={{ gap: 10 }}><AppText>Operator share: {payoutMoney(item.agentEarning, item.currency)}</AppText><AppText>Advances paid: {payoutMoney(item.advance.paid, item.currency)}</AppText><AppText>Recovery deduction: {payoutMoney(item.recoveryDeduction, item.currency)}</AppText><AppText variant="headline" weight="bold">{payoutMoney(item.balanceToYou, item.currency)}</AppText></View> : <>
      <AppText>Available without receipts: {payoutMoney(item.advance.offer?.availableWithoutEvidence, item.currency)}</AppText><AppText>Maximum with supplier receipts: {payoutMoney(item.advance.offer?.availableWithEvidence, item.currency)}</AppText>
      <AppText variant="caption" tone="muted">Your allowance is checked against the current payout policy when you submit.</AppText>
      <AppInput label={`Requested amount (${item.currency})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" editable={!busy} />
      <AppText weight="bold">Supplier receipts</AppText><AppText variant="caption" tone="muted">Optional evidence increases your allowance where permitted. PDF, JPG or PNG, up to 5 MB each.</AppText>
      {receipts.map((r, index) => <View key={index} style={{ padding: 14, borderWidth: 1, borderColor: "#BDCEC5", borderRadius: 8, gap: 10 }}><AppInput label="Supplier / purpose" value={r.description} maxLength={200} editable={!busy} onChangeText={description => setReceipts(rows => rows.map((v,i) => i === index ? { ...v, description } : v))} /><AppInput label={`Receipt amount (${item.currency})`} value={r.amount} keyboardType="decimal-pad" editable={!busy} onChangeText={value => setReceipts(rows => rows.map((v,i) => i === index ? { ...v, amount: value } : v))} /><AppButton title={r.name || "Upload receipt"} disabled={busy} onPress={() => void upload(index)} /><AppButton title="Remove receipt" disabled={busy} onPress={() => setReceipts(rows => rows.filter((_,i) => i !== index))} /></View>)}
      {receipts.length < 10 ? <AppButton title="Add supplier receipt" disabled={busy} onPress={() => setReceipts(rows => [...rows, { description: "", amount: "", evidenceUrl: "", name: "" }])} /> : null}
      <AppText weight="bold">Current allowance: {payoutMoney(item.advance.offer && evidence.every(r => Number.isFinite(r.amount)) ? advanceMaximum(item.advance.offer, evidence) : null, item.currency)}</AppText>
    </>}
    <Pressable accessibilityRole="link" disabled={busy} onPress={() => void readPolicy()}><AppText style={{ color: colors.primary, textDecorationLine: "underline" }}>Read Tour Operator Disbursement Policy</AppText></Pressable>
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent, disabled: busy || !policy }} disabled={busy || !policy} onPress={() => setConsent(v => !v)} style={{ flexDirection: "row", gap: 10, padding: 15, borderWidth: 1, borderColor: consent ? colors.primary : "#BDCEC5", borderRadius: 8 }}><AppText weight="bold">{consent ? "☑" : "☐"}</AppText><AppText variant="bodySmall" style={{ flex: 1 }}>I agree with the Tour Operator Disbursement Policy and confirm my payout destination is correct.</AppText></Pressable>
    {!policy ? <AppText variant="caption" tone="muted">Read the policy to enable confirmation.</AppText> : null}{error ? <AppText tone="danger" accessibilityRole="alert">{error}</AppText> : null}
    <AppButton title={busy ? "Please wait…" : "Review and send claim"} disabled={busy || !!problem} onPress={confirm} />
    {problem && consent ? <AppText variant="caption" tone="muted">{problem}</AppText> : null}
  </ScrollView><Modal visible={policyOpen} animationType="slide" onRequestClose={() => setPolicyOpen(false)}><ScrollView contentContainerStyle={{ padding: 22, paddingTop: 54, paddingBottom: 44, gap: 16 }}><AppButton title="Back to claim" onPress={() => setPolicyOpen(false)} /><AppText variant="headline" weight="bold">{policy?.title}</AppText><AppText tone="muted">Updated {policy?.lastUpdated}</AppText>{policy?.sections.map((s,i) => <View key={i} style={{ gap: 10 }}><AppText weight="bold">{s.title}</AppText>{s.paragraphs.map((p,j) => <AppText key={j} variant="bodySmall" style={{ lineHeight: 22 }}>{p}</AppText>)}</View>)}</ScrollView></Modal></Modal>;
}
