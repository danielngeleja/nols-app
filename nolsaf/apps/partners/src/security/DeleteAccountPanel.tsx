import { AppButton, AppInput, AppText, colors, getErrorMessage, spacing, type ApiError } from "@nolsaf/native-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, StyleSheet, View } from "react-native";
import { useAuth } from "../auth";
import { closeAccount, fetchDeletionReview, parseDeletionReview, type DeletionReview } from "./accountDeletion";

export function DeleteAccountPanel({ onWorking }: { onWorking: (busy: boolean) => void }) {
  const { token, signOut } = useAuth();
  const [review, setReview] = useState<DeletionReview | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const revision = useRef(0), operation = useRef(false), activeToken = useRef(token);
  activeToken.current = token;
  const expected = review?.confirmationName.trim() ?? "";
  const eligible = Boolean(review?.eligible && !loading);
  useEffect(() => { onWorking(busy); return () => onWorking(false); }, [busy, onWorking]);
  const load = useCallback(async () => {
    if (!token || operation.current) return;
    const current = ++revision.current;
    setLoading(true); setError(""); setReview(null);
    try { const result = await fetchDeletionReview(token); if (current === revision.current) setReview(result); }
    catch (failure) { if (current === revision.current) setError(getErrorMessage(failure, "Could not check outstanding responsibilities. Refresh to try again.")); }
    finally { if (current === revision.current) setLoading(false); }
  }, [token]);
  useEffect(() => {
    activeToken.current = token;
    setName(""); setReviewed(false); void load();
    const subscription = AppState.addEventListener("change", state => { if (state === "active") void load(); });
    return () => { ++revision.current; subscription.remove(); activeToken.current = null; };
  }, [load]);
  async function remove() {
    if (!token || activeToken.current !== token || operation.current || !eligible || !expected || name.trim().toLocaleLowerCase() !== expected.toLocaleLowerCase()) return;
    operation.current = true; ++revision.current; setBusy(true); setError("");
    try { await closeAccount(token, name); if (activeToken.current === token) await signOut(); }
    catch (failure) {
      if (activeToken.current !== token) return;
      setReview(null); setReviewed(false); setName("");
      const payload = (failure as ApiError)?.payload as { review?: unknown } | undefined;
      if (payload?.review) { try { setReview(parseDeletionReview(payload.review)); } catch { /* Keep closure disabled on an invalid response. */ } }
      setError(getErrorMessage(failure, "Could not close your account. Refresh the review before trying again."));
    }
    finally { operation.current = false; setBusy(false); }
  }
  return <View style={{ gap: spacing[4] }}>
    <AppText variant="titleSm" weight="bold">Close your account</AppText>
    <AppText variant="bodySmall" tone="muted">Bookings, leases, assigned work and payments must be completed or formally resolved first. Closing your account does not cancel them.</AppText>
    {loading ? <View style={styles.status}><ActivityIndicator color={colors.primary} /><AppText variant="bodySmall" tone="muted">Checking your responsibilities...</AppText></View> : null}
    {review ? <View style={styles.review}>
      <AppText variant="bodySmall" weight="bold">{review.eligible ? "Ready for closure" : "Complete these before closing"}</AppText>
      {review.blockers.map(blocker => <View key={blocker.code} style={styles.blocker}>
        <View style={styles.row}><AppText variant="bodySmall" weight="semiBold" style={{ flex: 1 }}>{blocker.title}</AppText><View style={styles.count}><AppText variant="caption" weight="bold" style={{ color: "#82531B" }}>{blocker.count}</AppText></View></View>
        <AppText variant="caption" tone="muted" style={{ lineHeight: 19 }}>{blocker.action}</AppText>
      </View>)}
      {review.eligible ? <AppText variant="caption" tone="muted">No outstanding responsibilities were found. The server checks again when you confirm.</AppText> : null}
    </View> : null}
    {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
    <AppButton title={loading ? "Checking account..." : "Refresh account review"} variant="secondary" disabled={loading || busy} onPress={() => void load()} />
    {eligible && !reviewed ? <AppButton title="Review account closure" variant="danger" onPress={() => setReviewed(true)} /> : null}
    {eligible && reviewed ? <>
      <AppText variant="bodySmall" tone="muted">Your listings will be withdrawn and access will end. Required booking, payment and audit records are retained. This cannot be undone.</AppText>
      <AppText variant="bodySmall">Type your saved account name: {expected}</AppText>
      <AppInput label="Full name" value={name} onChangeText={setName} editable={!busy} autoCorrect={false} autoCapitalize="words" />
      <AppButton title="Permanently close account" variant="danger" loading={busy} disabled={!expected || name.trim().toLocaleLowerCase() !== expected.toLocaleLowerCase() || busy}
        onPress={() => Alert.alert("Permanently close your account?", "The server will check your responsibilities again before withdrawing your listings and closing access.", [
          { text: "Cancel", style: "cancel" }, { text: "Close account", style: "destructive", onPress: () => void remove() }
        ])} />
    </> : null}
  </View>;
}
const styles = StyleSheet.create({
  status: { flexDirection: "row", alignItems: "center", gap: 10 },
  review: { borderWidth: 1, borderColor: "#DFE7E5", borderRadius: 10, padding: 14, gap: 12, backgroundColor: "#FFFFFF" },
  blocker: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#DFE7E5", paddingTop: 12, gap: 5 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  count: { minWidth: 24, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: "#FAEEDC", alignItems: "center" },
});
