import * as Clipboard from "expo-clipboard";
import { Copy, Printer, ReceiptText, TicketCheck, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { getErrorMessage } from "../lib/apiClient";
import { colors, radius, spacing } from "../theme";
import { fetchCustomerTourReceipt, fetchCustomerTourReceiptHtml, fetchCustomerTourVoucher, TourDocumentKind, TourReceipt, TourVoucher } from "../tours";
import { AmountText } from "./AmountText";
import { AppButton } from "./AppButton";
import { AppText } from "./AppText";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

type TourDoc = { kind: "voucher"; data: TourVoucher } | { kind: "receipt"; data: TourReceipt };
const voucherStatus = {
  VALID: { title: "Valid for meetup", detail: "Show this voucher and your photo ID to your guide." },
  USED: { title: "Voucher used", detail: "Your meetup was already recorded." },
  EXPIRED: { title: "Voucher expired", detail: "The travel dates on this voucher have passed." },
  UNPAID: { title: "Awaiting payment", detail: "Your voucher becomes valid when payment is confirmed." },
  CANCELLED: { title: "Voucher cancelled", detail: "This trip was cancelled." }
};
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Africa/Dar_es_Salaam" });

function documentDate(value?: string | null) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? dateFormat.format(date) : "";
}

export function TourBookingDocumentSheet({ kind, token, booking, onClose }: {
  kind: TourDocumentKind | null;
  token?: string | null;
  booking: number | string;
  onClose: () => void;
}) {
  const bottom = useSheetBottomInset(spacing[4]);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<TourDoc | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [printing, setPrinting] = useState(false);
  const [copied, setCopied] = useState(false);
  const voucher = kind === "voucher" && result?.kind === "voucher" ? result.data : null;
  const receipt = kind === "receipt" && result?.kind === "receipt" ? result.data : null;
  const Icon = kind === "voucher" ? TicketCheck : ReceiptText;

  useEffect(() => {
    setResult(null);
    setError("");
    setActionError("");
    setCopied(false);
    if (!kind) return;
    if (!token) {
      setError("Sign in to view your tour documents.");
      return;
    }
    let active = true;
    const request: Promise<TourDoc> = kind === "voucher"
      ? fetchCustomerTourVoucher(token, booking).then((data) => ({ kind: "voucher", data }))
      : fetchCustomerTourReceipt(token, booking).then((data) => ({ kind: "receipt", data }));
    void request.then((document) => {
      if (active) setResult(document);
    }).catch((failure) => {
      if (active) setError(getErrorMessage(failure, "Could not load the document. Try again."));
    });
    return () => { active = false; };
  }, [kind, token, booking, attempt]);

  async function printReceipt() {
    if (!token || !receipt || printing) return;
    setPrinting(true);
    setActionError("");
    try {
      const html = await fetchCustomerTourReceiptHtml(token, booking);
      const print = require("expo-print") as typeof import("expo-print");
      await print.printAsync({ html });
    } catch (failure) {
      setActionError(getErrorMessage(failure, "Could not open receipt printing. Try again."));
    } finally {
      setPrinting(false);
    }
  }

  async function copyVoucher() {
    if (!voucher) return;
    try {
      await Clipboard.setStringAsync(voucher.voucherIdentity.voucherNumber);
      setCopied(true);
      setActionError("");
    } catch {
      setActionError("Could not copy the voucher number.");
    }
  }

  const status = voucher ? voucherStatus[voucher.voucherStatus] : null;
  const document = voucher || receipt;
  const dates = voucher ? [...new Set([documentDate(voucher.startDate), documentDate(voucher.endDate)].filter(Boolean))].join(" to ") : "";

  return (
    <SheetModal visible={kind !== null} onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} accessible={false} />
        <View accessibilityViewIsModal style={[styles.sheet, { paddingBottom: bottom }]}>
          <View style={styles.header}>
            <View style={styles.icon}><Icon size={21} color={colors.primary} /></View>
            <View style={styles.flex}>
              <AppText variant="titleSm" weight="bold" accessibilityRole="header">{kind === "voucher" ? "Tour voucher" : "Tour receipt"}</AppText>
              {document?.title ? <AppText variant="caption" tone="muted">{document.title}</AppText> : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close document" onPress={onClose} style={styles.close}>
              <X size={19} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body}>
            {error ? (
              <>
                <AppText variant="bodySmall" tone="danger" accessibilityLiveRegion="polite">{error}</AppText>
                <AppButton title="Try again" variant="secondary" onPress={() => setAttempt((n) => n + 1)} />
              </>
            ) : !document ? (
              <View style={styles.loading}>
                <ActivityIndicator color={colors.primary} />
                <AppText variant="bodySmall" tone="muted">Loading your {kind}…</AppText>
              </View>
            ) : (
              <>
                {voucher && status ? (
                  <View style={styles.summary}>
                    <AppText variant="bodySmall" weight="bold" tone="primary">{status.title}</AppText>
                    <AppText variant="caption" tone="muted">{status.detail}</AppText>
                    {voucher.qrDataUrl ? (
                      <Image source={{ uri: voucher.qrDataUrl }} style={styles.qr} resizeMode="contain" accessibilityLabel="Voucher QR code" />
                    ) : null}
                    <AppText variant="bodySmall" weight="mono" style={styles.code}>{voucher.voucherIdentity.voucherNumber}</AppText>
                  </View>
                ) : null}
                {receipt ? (
                  <View style={styles.summary}>
                    <AppText variant="caption" weight="bold" tone="primary">Amount paid</AppText>
                    <AmountText amount={receipt.amount} currency={receipt.currency} variant="title" tone="primary" />
                  </View>
                ) : null}
                <View>
                  <Fact label="Booking code" value={document.bookingCode} />
                  <Fact label="Booked by" value={document.guestName} />
                  <Fact label="Travellers" value={document.travelerCount != null ? String(document.travelerCount) : ""} />
                  {voucher ? <><Fact label="Travel dates" value={dates} /><Fact label="Destination" value={voucher.destination} /></> : null}
                  {receipt ? <><Fact label="Paid on" value={documentDate(receipt.paidAt)} /><Fact label="Payment reference" value={receipt.paymentRef} /></> : null}
                </View>
                {actionError ? <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">{actionError}</AppText> : null}
                {voucher ? <AppButton title={copied ? "Voucher number copied" : "Copy voucher number"} variant="secondary"
                  icon={<Copy size={16} color={colors.primary} />} onPress={() => void copyVoucher()} /> : null}
                {receipt ? <AppButton title="Print or save PDF" loading={printing}
                  icon={<Printer size={16} color={colors.white} />} onPress={() => void printReceipt()} /> : null}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </SheetModal>
  );
}

function Fact({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <View style={styles.fact}>
      <AppText variant="caption" tone="muted" style={styles.factLabel}>{label}</AppText>
      <AppText variant="bodySmall" weight="semiBold" style={styles.factValue}>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(2, 6, 23, 0.46)" },
  sheet: { maxHeight: "90%", backgroundColor: colors.card, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[4], paddingVertical: spacing[2], borderBottomWidth: 1, borderColor: colors.border },
  icon: { alignItems: "center", justifyContent: "center", width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  close: { alignItems: "center", justifyContent: "center", width: 44, height: 44 },
  flex: { flex: 1, minWidth: 0 },
  body: { padding: spacing[4], gap: spacing[3] },
  loading: { flexDirection: "row", alignItems: "center", gap: spacing[2], minHeight: 44 },
  summary: { alignItems: "center", backgroundColor: colors.brand[50], borderRadius: radius.sm, padding: spacing[3], gap: spacing[1] },
  qr: { width: 146, height: 146, marginVertical: spacing[2] },
  code: { textAlign: "center", marginTop: spacing[2] },
  fact: { flexDirection: "row", alignItems: "baseline", gap: spacing[2], paddingVertical: spacing[2], borderBottomWidth: 1, borderColor: colors.border },
  factLabel: { flex: 1 },
  factValue: { flex: 2, minWidth: 0, textAlign: "right" },
});
