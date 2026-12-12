import { AppButton, AppText, colors, getErrorMessage, radius, spacing } from "@nolsaf/native-ui";
import { Banknote, CheckCircle2, FileText, ReceiptText, ShieldCheck, X } from "lucide-react-native";
import QRCode from "qrcode";
import { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { useAuth } from "../auth";
import { downloadReceiptPdf } from "../lib/receiptPdf";

import { formatPayoutDocumentDate, formatTzs, invoicePayout, invoicePresentation, type OwnerRevenueInvoice, type OwnerRevenueReceipt } from "../ownerRevenue";

type Mode = "invoice" | "receipt";
type Row = [label: string, value: string | null | undefined];

export const invoiceStatusColors = {
  primary: { fill: colors.brand[50], text: colors.primary, border: colors.brand[200] },
  warning: { fill: colors.accent.amberSoft, text: colors.accent.amberDark, border: "#ead195" },
  danger: { fill: "#fff1f2", text: "#a12730", border: "#fae3e6" },
  muted: { fill: colors.surface, text: colors.mutedText, border: colors.border },
};

export function OwnerPayoutDocumentView({ invoice, receipt, mode, loading, error, onMode, onRetry, onClose }: {
  invoice: OwnerRevenueInvoice | null;
  receipt: OwnerRevenueReceipt | null;
  mode: Mode;
  loading: boolean;
  error: string;
  onMode: (mode: Mode) => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { token } = useAuth();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const [downloadNotice, setDownloadNotice] = useState("");
  const downloadBusy = useRef(false);
  async function downloadReceipt() {
    const document = receipt?.invoice ?? invoice;
    if (!token || !document || downloadBusy.current) return;
    downloadBusy.current = true;
    setDownloading(true);
    setDownloadError("");
    setDownloadNotice("");
    try {
      const saved = await downloadReceiptPdf(token, document.id, document.receiptNumber);
      if (saved) setDownloadNotice("Receipt PDF ready.");
    } catch (failure) {
      setDownloadError(getErrorMessage(failure, "The receipt could not be downloaded. Please try again."));
    } finally {
      downloadBusy.current = false;
      setDownloading(false);
    }
  }
  const active = mode === "receipt" ? receipt?.invoice ?? invoice : invoice;
  const paid = invoice?.status?.toUpperCase() === "PAID";
  const showReceipt = paid || mode === "receipt";
  const title = mode === "receipt" ? "Payout receipt" : "Invoice";
  const Icon = mode === "receipt" ? ReceiptText : FileText;

  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View style={styles.headerIcon}><Icon size={19} color={colors.primary} /></View>
          <AppText variant="titleSm" weight="bold" style={styles.flex} accessibilityRole="header">{title}</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel="Close document" onPress={onClose} style={styles.close}>
            <X size={20} color={colors.ink} />
          </Pressable>
        </View>
        {showReceipt ? <View accessibilityRole="tablist" style={styles.tabs}>
          {(["invoice", "receipt"] as const).map((item) => (
            <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: item === mode }} onPress={() => onMode(item)}
              style={[styles.tab, item === mode && styles.selectedTab]}>
              <AppText variant="bodySmall" weight="bold" tone={item === mode ? "primary" : "muted"}>{item === "invoice" ? "Invoice" : "Receipt"}</AppText>
            </Pressable>
          ))}
        </View> : null}
      </View>
      <ScrollView key={mode} contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing[5] }]}>
        {error ? <View style={styles.error}>
          <AppText variant="bodySmall" accessibilityRole="alert" tone="danger">{error}</AppText>
          <AppButton title="Try again" variant="secondary" onPress={onRetry} />
        </View> : loading || !active ? <View style={styles.loader}>
          <ActivityIndicator color={colors.primary} />
          <AppText variant="bodySmall" tone="muted" accessibilityLiveRegion="polite">{mode === "receipt" ? "Opening receipt…" : "Opening invoice…"}</AppText>
        </View> : <>
          {mode === "receipt" && receipt ? <View style={styles.download}>
            <AppButton title="Download receipt PDF" variant="secondary" loading={downloading} disabled={downloading || !token} onPress={() => void downloadReceipt()} />
            {downloadError ? <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">{downloadError}</AppText> : null}
            {downloadNotice ? <AppText variant="caption" tone="primary" accessibilityLiveRegion="polite">{downloadNotice}</AppText> : null}
          </View> : null}
          <DocumentBody invoice={active} receipt={mode === "receipt" ? receipt : null} />
        </>}
      </ScrollView>
    </View>
  </Modal>;
}

function DocumentBody({ invoice, receipt }: { invoice: OwnerRevenueInvoice; receipt: OwnerRevenueReceipt | null }) {
  const state = invoicePresentation(invoice.status);
  const tone = invoiceStatusColors[state.tone];
  const status = invoice.status?.toUpperCase();
  const paid = status === "PAID";
  const booking = invoice.booking;
  const property = booking?.property;
  const amount = invoice.netPayable != null || invoice.total != null ? formatTzs(invoicePayout(invoice)) : null;
  const propertyAddress = [...new Set([property?.city, property?.district, property?.regionName, property?.country].filter(Boolean))].join(", ");
  const ownerName = invoice.senderName || invoice.owner?.fullName || invoice.owner?.name;
  const issueDate = formatPayoutDocumentDate(invoice.issuedAt ?? invoice.createdAt);
  const paidDate = formatPayoutDocumentDate(invoice.paidAt);
  const reason = status === "REJECTED" ? invoice.rejectedReason || invoice.rejectionReason : null;
  const qr = useMemo(() => {
    if (!receipt?.qrPayload) return null;
    try {
      const { modules } = QRCode.create(JSON.stringify(receipt.qrPayload), { errorCorrectionLevel: "M" });
      const path = Array.from(modules.data, (on, index) => on
        ? `M${index % modules.size + 4} ${Math.floor(index / modules.size) + 4}h1v1h-1z` : "").join("");
      return { path, size: modules.size + 8 };
    } catch {
      return null;
    }
  }, [receipt]);

  return <>
    <View style={[styles.summary, receipt && styles.paidSummary]}>
      <View style={styles.summaryTop}>
        <View style={styles.flex}>
          <AppText variant="caption" tone="muted" weight="semiBold">{receipt ? "Amount paid" : "Invoice amount"}</AppText>
          {amount ? <AppText variant="headline" weight="extraBold" style={styles.amount}>{amount}</AppText> : null}
        </View>
        <View style={[styles.status, { backgroundColor: tone.fill, borderColor: tone.border }]}>
          {paid ? <CheckCircle2 size={14} color={tone.text} /> : null}
          <AppText variant="caption" weight="bold" style={{ color: tone.text }}>{state.label}</AppText>
        </View>
      </View>
      {property?.title ? <AppText variant="bodySmall" weight="bold">{property.title}</AppText> : null}
      {!receipt ? <>
        <AppText variant="bodySmall" tone="muted">{reason || state.message}</AppText>
        {state.step !== null ? <Progress step={state.step} waiting={state.tone === "warning"} sending={status === "PROCESSING"} /> : null}
      </> : null}
    </View>

    {receipt ? <Details title="Payment details" icon={<Banknote size={17} color={colors.primary} />} rows={[
      ["Receipt number", invoice.receiptNumber],
      ["Paid on", paidDate],
      ["Payment method", invoice.paymentMethod],
      ["Payment reference", invoice.paymentRef],
      ["Invoice number", invoice.invoiceNumber],
    ]} /> : <Details title="Invoice details" icon={<FileText size={17} color={colors.primary} />} rows={[
      ["Invoice number", invoice.invoiceNumber || String(invoice.id)],
      ["Issued on", issueDate],
      ["Verified on", formatPayoutDocumentDate(invoice.verifiedAt)],
      ["Approved on", formatPayoutDocumentDate(invoice.approvedAt)],
      ["Paid on", paidDate],
      ["From", ownerName],
      ["To", invoice.receiverName],
      ["Billing address", invoice.senderAddress],
      ["Recipient address", invoice.receiverAddress],
    ]} />}
    <Details title="Booking" rows={[
      ["Booking reference", booking?.code?.codeVisible || (invoice.bookingId || booking?.id ? String(invoice.bookingId || booking?.id) : null)],
      ["Check-in", formatPayoutDocumentDate(booking?.checkIn, false)],
      ["Check-out", formatPayoutDocumentDate(booking?.checkOut, false)],
      ["Location", propertyAddress],
    ]} />
    {qr ? <View style={styles.qrCard}>
      <AppText variant="bodySmall" weight="bold">Verify this receipt</AppText>
      <View style={styles.qr}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${qr.size} ${qr.size}`} accessibilityLabel="Receipt verification QR code">
          <Path d={qr.path} fill={colors.primaryDeep} />
        </Svg>
      </View>
      <View style={styles.qrCaption}>
        <ShieldCheck size={16} color={colors.primary} />
        <AppText variant="caption" tone="muted">Scan the QR code to verify the receipt.</AppText>
      </View>
    </View> : null}
  </>;
}

const milestones = ["Submitted", "Verified", "Approved", "Paid"];
function Progress({ step, waiting, sending }: { step: number; waiting: boolean; sending: boolean }) {
  const waitingIndex = sending ? step : waiting ? step - 1 : -1;
  return <View style={styles.progress} accessible accessibilityLabel={`Invoice progress, ${sending ? "sending" : step ? milestones[step - 1] : "draft"}`}>
    {milestones.map((label, index) => <View key={label} style={styles.milestone}>
      <View style={[styles.progressBar, index < step && styles.complete, index === waitingIndex && styles.waiting]} />
      <AppText variant="caption" weight={index === step - 1 ? "bold" : "regular"}
        tone={index < step ? "default" : "muted"} style={styles.milestoneText}>{label}</AppText>
    </View>)}
  </View>;
}

function Details({ title, icon, rows }: { title: string; icon?: React.ReactNode; rows: Row[] }) {
  const visible = rows.filter(([, value]) => value?.trim());
  if (!visible.length) return null;
  return <View style={styles.details}>
    <View style={styles.detailHeader}>{icon}<AppText variant="bodySmall" weight="bold" accessibilityRole="header">{title}</AppText></View>
    {visible.map(([label, value]) => <View key={label} style={styles.detailRow}>
      <AppText variant="caption" tone="muted" style={styles.detailLabel}>{label}</AppText>
      <AppText selectable variant="bodySmall" weight="semiBold" style={styles.detailValue}>{value}</AppText>
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  header: { backgroundColor: colors.white, borderBottomColor: colors.border, borderBottomWidth: 1 },
  headerRow: { width: "100%", maxWidth: 600, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[2], paddingHorizontal: spacing[4] },
  headerIcon: { backgroundColor: colors.brand[50], borderRadius: radius.sm, padding: spacing[2] },
  close: { height: 44, width: 44, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1, minWidth: 0 },
  tabs: { width: "100%", maxWidth: 600, alignSelf: "center", flexDirection: "row", paddingHorizontal: spacing[4], gap: spacing[3] },
  tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent" },
  selectedTab: { borderBottomColor: colors.primary },
  scroll: { width: "100%", maxWidth: 600, alignSelf: "center", padding: spacing[4], gap: spacing[3] },
  summary: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing[4], gap: spacing[2] },
  paidSummary: { backgroundColor: colors.brand[50], borderColor: colors.borderBrand },
  summaryTop: { flexDirection: "row", gap: spacing[2], alignItems: "flex-start" },
  amount: { color: colors.primaryDeep, fontVariant: ["tabular-nums"] },
  status: { maxWidth: "42%", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing[2], paddingVertical: 4, borderWidth: 1, borderRadius: radius.sm },
  progress: { marginTop: spacing[2], flexDirection: "row", gap: spacing[1] },
  milestone: { flex: 1, minWidth: 0, gap: spacing[1] },
  milestoneText: { fontSize: 11 },
  progressBar: { height: 4, borderRadius: radius.sm, backgroundColor: colors.border },
  complete: { backgroundColor: colors.primary },
  waiting: { backgroundColor: colors.accent.amber },
  details: { backgroundColor: colors.white, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing[4] },
  detailHeader: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingVertical: spacing[3] },
  detailRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: spacing[3], borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing[3] },
  detailLabel: { flexBasis: "36%", flexShrink: 1 },
  detailValue: { textAlign: "right", flex: 1, minWidth: 0 },
  qrCard: { alignItems: "center", gap: spacing[2], backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing[3] },
  qr: { width: 168, height: 168, backgroundColor: colors.white },
  qrCaption: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  download: { gap: spacing[2] },
  loader: { alignItems: "center", padding: spacing[6], gap: spacing[2] },
  error: { backgroundColor: "#fff1f2", borderColor: "#fae3e6", borderWidth: 1, borderRadius: radius.md, padding: spacing[4], gap: spacing[3] },
});
