import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { CancelTerms, readCancelTerms } from "../properties/longStayApi";
import { colors, spacing } from "../theme";
import { ActionSheet } from "./ActionSheet";
import { AppButton } from "./AppButton";
import { AppInput } from "./AppInput";
import { AppText } from "./AppText";
import { StayPrice } from "./DisplayPrice";
import { LoadProblem } from "./LoadProblem";

/** Leaving a request, or a paid booking. After payment the refund is shown before anything is decided. */
export function StayCancelSheet({ token, stayRef, paid, busy, error, onCancel, onClose }: {
  token: string; stayRef: string; paid: boolean; busy: boolean; error: string; onCancel: (reason: string) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [terms, setTerms] = useState<{ terms: CancelTerms; currency: string } | null>(null);
  const [failed, setFailed] = useState("");
  const load = useCallback(() => {
    if (!paid) return;
    setFailed("");
    readCancelTerms(token, stayRef).then(setTerms).catch((failure) => setFailed(failure instanceof Error ? failure.message : "Could not load the refund."));
  }, [paid, stayRef, token]);
  useEffect(load, [load]);
  const ready = !paid || terms != null;
  return (
    <ActionSheet title={paid ? "Cancel this booking?" : "Take back your request?"} busy={busy} onClose={onClose}>
      {paid ? null : <AppText variant="bodySmall" tone="muted">You paid nothing, so nothing is taken. The landlord is told, and the home opens for others. If a card page is still open, close it first.</AppText>}
      {paid && failed ? <LoadProblem what="Your refund" message={failed} onRetry={load} /> : null}
      {paid && !failed && !terms ? <AppText variant="bodySmall" tone="muted">Working out your refund.</AppText> : null}
      {terms ? (
        <View style={styles.money}>
          <Line label="You get back" strong amount={terms.terms.refundToTenant} currency={terms.currency} />
          {terms.terms.nolsafKeeps > 0 ? <Line label="NoLSAF keeps" amount={terms.terms.nolsafKeeps} currency={terms.currency} /> : null}
          {terms.terms.landlordPayout > 0 ? <Line label="The landlord receives" amount={terms.terms.landlordPayout} currency={terms.currency} /> : null}
          <AppText variant="label" tone="muted">{terms.terms.daysToMoveIn > 0 ? `Move-in is in ${terms.terms.daysToMoveIn} ${terms.terms.daysToMoveIn === 1 ? "day" : "days"}. The amount depends on how early you cancel.` : "Move-in day is here. The amount depends on how early you cancel."}</AppText>
        </View>
      ) : null}
      {ready ? (
        <>
          <AppInput label="Why?" value={reason} onChangeText={setReason} maxLength={300} editable={!busy} placeholder="A few words" />
          {error ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{error}</AppText> : null}
          <AppButton title={paid ? "Yes, cancel it" : "Yes, take it back"} variant="danger" loading={busy} disabled={busy || reason.trim().length < 5} onPress={() => onCancel(reason.trim())} />
        </>
      ) : null}
      <AppButton title="Keep it" variant="secondary" disabled={busy} onPress={onClose} />
    </ActionSheet>
  );
}

function Line({ label, amount, currency, strong }: { label: string; amount: number; currency: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <AppText variant="bodySmall" weight={strong ? "semiBold" : "regular"} tone={strong ? "default" : "muted"} style={styles.flex}>{label}</AppText>
      <StayPrice amount={amount} currency={currency} showSettlementNote={false} variant={strong ? "titleSm" : "bodySmall"} weight="bold" tone={strong && amount > 0 ? "success" : "default"} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  money: { gap: spacing[2], paddingBottom: spacing[3], borderBottomWidth: 1, borderColor: colors.brand[100] },
  line: { flexDirection: "row", alignItems: "center", gap: spacing[3] }
});
