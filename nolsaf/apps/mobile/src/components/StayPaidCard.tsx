import { Check, FileText, Key } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { downloadReceipt, openStayReceipt } from "../bookings/stayReceipt";
import { stayReceiptPath, TenantStay } from "../properties/longStayApi";
import { formatStayDay, formatStayDeadline } from "../properties/longStayDates";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { StayPrice } from "./DisplayPrice";

/** After the first payment: what was paid, where the money is, and how far the keys are. */
export function StayPaidCard({ stay, token, today }: { stay: TenantStay; token: string; today: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!stay.paidAt || !stay.money) return null;
  const moveIn = stay.offer?.moveInDate;
  const waiting = stay.status === "RESERVED" && !stay.moveIn.tenantConfirmedAt;
  const days = waiting && moveIn ? Math.max(0, Math.round((Date.parse(moveIn) - Date.parse(today)) / 86_400_000)) : 0;
  const held = stay.status === "RESERVED" || stay.status === "MOVE_IN" || stay.status === "DISPUTED";
  const refund = stay.status === "CANCELLED" ? stay.cancellation : null;

  async function receipt() {
    setBusy(true);
    setError("");
    try {
      await openStayReceipt(await downloadReceipt(token, stayReceiptPath(stay.ref), stay.ref));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "We could not open your receipt. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={styles.tick}><Check size={18} color={colors.white} strokeWidth={3} /></View>
        <View style={styles.flex}>
          <AppText variant="label" weight="medium" tone="success">You paid</AppText>
          <StayPrice amount={stay.receiptAmount ?? stay.money.bookingAmount} currency={stay.money.currency} showSettlementNote={false} variant="titleSm" weight="bold" />
          <AppText variant="label" tone="muted">{`First rent and our service fee, ${formatStayDeadline(stay.paidAt)}`}</AppText>
        </View>
      </View>
      {held ? <AppText variant="label" tone="muted" style={styles.note}>{stay.status === "DISPUTED" ? "NoLSAF keeps this money safe until the problem is decided." : "NoLSAF keeps this money safe. The landlord is paid only after the move-in."}</AppText> : null}
      {days > 0 && moveIn ? (
        <View accessible style={styles.keys}>
          <Key size={20} color={colors.primary} />
          <AppText variant="bodySmall" style={styles.flex}><AppText variant="bodySmall" weight="bold" tone="primary">{days === 1 ? "1 day" : `${days} days`}</AppText> to your keys</AppText>
          <AppText variant="label" tone="muted">{formatStayDay(moveIn)}</AppText>
        </View>
      ) : null}
      {refund ? (
        <View accessible style={styles.keys}>
          <AppText variant="bodySmall" weight="medium" style={styles.flex}>{refund.refundToTenant > 0 ? "Your refund" : "No refund under the cancellation rules"}</AppText>
          {refund.refundToTenant > 0 ? <StayPrice amount={refund.refundToTenant} currency={stay.money.currency} showSettlementNote={false} variant="bodySmall" weight="bold" tone="success" /> : null}
        </View>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={() => void receipt()} style={styles.receipt}>
        <FileText size={18} color={colors.primary} />
        <AppText variant="bodySmall" weight="semiBold" tone="primary">{busy ? "Opening your receipt" : "Open my receipt"}</AppText>
      </Pressable>
      {error ? <AppText variant="label" tone="danger" accessibilityRole="alert" style={styles.note}>{error}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  card: { borderWidth: 1, borderColor: colors.brand[200], borderRadius: radius.sm, backgroundColor: colors.card, overflow: "hidden" },
  top: { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[3] },
  tick: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.success },
  note: { paddingHorizontal: spacing[3], paddingBottom: spacing[3] },
  keys: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], borderTopWidth: 1, borderColor: colors.brand[100] },
  receipt: { minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2], borderTopWidth: 1, borderColor: colors.brand[100], backgroundColor: colors.brand[50] }
});
