import { AppButton, AppText, colors, getErrorMessage, radius, spacing } from "@nolsaf/native-ui";
import { ChevronRight, FileText } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";

import { loadLegacyPayoutClaims, loadPayoutStatement, submitLegacyPayoutClaim } from "../ownerPayouts";
import { fetchOwnerRevenueInvoiceDetail, fetchOwnerRevenueReceipt } from "../ownerRevenue/api";
import { invoicePresentation } from "../ownerRevenue/format";
import type { OwnerRevenueInvoice, OwnerRevenueReceipt } from "../ownerRevenue/types";
import { OwnerPayoutDocumentView } from "./OwnerPayoutDocumentView";

export type PayoutDocument = { reference: string } | { invoice: OwnerRevenueInvoice; receipt?: boolean };

export function LegacyPayoutClaims({ token, finished, onDocument }: {
  token: string; finished: boolean; onDocument: (document: PayoutDocument) => void;
}) {
  const [claims, setClaims] = useState<OwnerRevenueInvoice[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const revision = useRef(0);
  const write = useRef(false);
  const load = useCallback(async (beforeId?: number) => {
    const request = ++revision.current;
    setLoading(true);
    setError("");
    try {
      const result = await loadLegacyPayoutClaims(token, finished, beforeId);
      if (request !== revision.current) return;
      setClaims((current) => beforeId ? [...current, ...result.items.filter((item) => !current.some((row) => row.id === item.id))] : result.items);
      setNext(result.next);
    } catch (failure) {
      if (request === revision.current) setError(getErrorMessage(failure, "Could not load older claims."));
    } finally {
      if (request === revision.current) setLoading(false);
    }
  }, [token, finished]);

  useEffect(() => {
    void load();
    return () => { ++revision.current; };
  }, [load]);

  function confirmClaim(item: OwnerRevenueInvoice) {
    Alert.alert("Submit payout claim?", "NoLSAF will review this invoice.", [
      { text: "Cancel", style: "cancel" },
      { text: "Submit claim", onPress: () => void submit(item.id) },
    ]);
  }

  async function submit(id: number) {
    if (write.current) return;
    write.current = true;
    setSubmitting(id);
    setError("");
    setNotice("");
    try {
      const result = await submitLegacyPayoutClaim(token, id);
      setClaims((current) => current.map((item) => item.id === id ? { ...item, status: result.status } : item));
      setNotice("Claim submitted for review.");
    } catch (failure) {
      setError(getErrorMessage(failure, "Could not confirm submission. Reload the claim to check its status."));
    } finally {
      write.current = false;
      setSubmitting(null);
    }
  }

  return <View style={styles.card}>
    <AppText weight="bold">{finished ? "Older claim receipts" : "Open older claims"}</AppText>
    {loading ? <ActivityIndicator color={colors.primary} accessibilityLabel="Loading claims" /> : null}
    {error ? <>
      <AppText tone="danger" variant="bodySmall" accessibilityRole="alert">{error}</AppText>
      <AppButton title="Reload claims" variant="secondary" disabled={loading || submitting !== null} onPress={() => void load()} />
    </> : null}
    {notice ? <AppText tone="primary" variant="bodySmall" accessibilityLiveRegion="polite">{notice}</AppText> : null}
    {!loading && !error && !claims.length ? <AppText tone="muted" variant="caption">No {finished ? "completed" : "open"} older claims.</AppText> : null}
    {claims.map((item) => {
      const status = item.status.toUpperCase();
      const presentation = invoicePresentation(status);
      const paid = status === "PAID";
      return <View key={item.id} style={styles.claim}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${paid ? "View receipt" : "View invoice"} ${item.invoiceNumber}`}
          onPress={() => onDocument({ invoice: item, receipt: paid })} style={styles.action}>
          <View style={styles.mark}><FileText size={17} color={colors.primary} /></View>
          <View style={styles.flex}>
            <AppText variant="bodySmall" weight="bold">{item.booking?.property?.title || item.invoiceNumber}</AppText>
            <AppText variant="caption" tone={presentation.tone}>{presentation.label} · {item.invoiceNumber}</AppText>
          </View>
          <ChevronRight size={17} color={colors.primary} />
        </Pressable>
        {status === "DRAFT" ? <AppButton title="Submit claim" variant="secondary" disabled={submitting !== null} loading={submitting === item.id} onPress={() => confirmClaim(item)} /> : null}
      </View>;
    })}
    {next && !error ? <AppButton title="Load more claims" variant="secondary" disabled={loading} onPress={() => void load(next)} /> : null}
  </View>;
}

export function PayoutDocumentViewer({ token, document, onClose }: { token: string; document: PayoutDocument; onClose: () => void }) {
  const [invoice, setInvoice] = useState<OwnerRevenueInvoice | null>(null);
  const [receipt, setReceipt] = useState<OwnerRevenueReceipt | null>(null);
  const [mode, setMode] = useState<"invoice" | "receipt">("receipt" in document && document.receipt ? "receipt" : "invoice");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const needsReceipt = mode === "receipt" && !receipt;

  useEffect(() => {
    if (invoice && !needsReceipt) return;
    let cancelled = false;
    setError("");
    async function load() {
      try {
        const detail = invoice ?? await ("reference" in document
          ? loadPayoutStatement(token, document.reference)
          : fetchOwnerRevenueInvoiceDetail({ token, invoiceId: document.invoice.id }));
        const proof = needsReceipt ? await fetchOwnerRevenueReceipt({ token, invoiceId: detail.id }) : null;
        if (!cancelled) {
          setInvoice(detail);
          if (proof) setReceipt(proof);
        }
      } catch (failure) {
        if (!cancelled) setError(getErrorMessage(failure, "Could not open this payout document."));
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [token, document, invoice, needsReceipt, attempt]);

  return <OwnerPayoutDocumentView invoice={invoice} receipt={receipt} loading={!invoice || needsReceipt} mode={mode} error={error}
    onMode={(next) => { if (next !== mode) { setError(""); setMode(next); } }}
    onRetry={() => setAttempt((value) => value + 1)} onClose={onClose} />;
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.white, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, padding: spacing[4], gap: spacing[2] },
  claim: { borderTopWidth: 1, borderTopColor: colors.border, gap: spacing[2], paddingTop: spacing[2] },
  action: { flexDirection: "row", alignItems: "center", gap: spacing[2], minHeight: 48 },
  flex: { flex: 1 },
  mark: { backgroundColor: colors.brand[50], borderRadius: radius.sm, padding: spacing[2] },
});
