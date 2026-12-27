import { ChevronRight, Download, Equal, FileCheck2, House, KeyRound, LifeBuoy, PenLine, ShieldCheck, X } from "lucide-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import type { LongStayDetails } from "../properties";
import { leaseMoney } from "../properties/leaseMoments";
import { openLongStayPaymentGuide } from "../properties/longStayApi";
import { colors, radius, spacing } from "../theme";
import { AmountText } from "./AmountText";
import { AppText } from "./AppText";
import { SheetModal, useSheetBottomInset } from "./SheetModal";

const NODE = 34;
const months = (value: number) => `${value} ${value === 1 ? "month" : "months"}`;
const PROTECTED = [
  { Icon: ShieldCheck, title: "Checked", words: "The home passes our visit before booking opens" },
  { Icon: FileCheck2, title: "Written down", words: "Lease, receipt and move-in photos stay in the app" },
  { Icon: LifeBuoy, title: "Helped", words: "Report a problem in the app, and we step in" }
];

/** The move-in total in one row, and the sheet that shows every payment behind it. */
export function LeaseBreakdown({ terms, propertySlug, roomCode }: { terms: LongStayDetails; propertySlug: string; roomCode: string | null }) {
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [failed, setFailed] = useState(false);
  const bottomInset = useSheetBottomInset(spacing[3]);
  const close = () => setOpen(false);
  const quote = terms.minimumLeasePrice;
  const { currency } = terms;
  const money = leaseMoney(terms);
  const deposit = money.deposit ?? 0;
  const atKeys = money.balance + deposit;
  const saved = terms.monthlyRent - money.monthlyRent;
  async function download() {
    setDownloading(true);
    setFailed(false);
    try {
      await openLongStayPaymentGuide(propertySlug, roomCode);
    } catch {
      setFailed(true);
    } finally {
      setDownloading(false);
    }
  }
  return (
    <>
      <Pressable style={({ pressed }) => [styles.opener, pressed && styles.pressed]} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityHint="Shows every payment and how it is protected">
        <View style={styles.flex}>
          {money.total != null ? (
            <>
              <AppText variant="caption" tone="muted">{quote ? "All together, to move in" : "To move in, before our service fee"}</AppText>
              <AmountText amount={money.total} currency={currency} variant="bodySmall" weight="semiBold" />
            </>
          ) : null}
        </View>
        <AppText variant="bodySmall" weight="semiBold" tone="primary">Every detail</AppText>
        <ChevronRight color={colors.primary} size={18} />
      </Pressable>
      <SheetModal visible={open} onRequestClose={close}>
        <View style={styles.overlay}>
          <Pressable style={styles.backdrop} onPress={close} accessible={false} />
          <View style={[styles.sheet, { paddingBottom: bottomInset }]} accessibilityViewIsModal>
            <View style={styles.header}>
              <View style={styles.flex}>
                <AppText variant="titleSm" weight="bold" accessibilityRole="header">What you pay</AppText>
                <AppText variant="label" tone="muted">For a {terms.minTermMonths}-month lease</AppText>
              </View>
              <Pressable style={styles.close} onPress={close} accessibilityRole="button" accessibilityLabel="Close what you pay"><X size={20} color={colors.ink} /></Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.body}>
              <Stop Icon={PenLine} first title="When you both sign" to="To NoLSAF, by card" amount={money.booking} currency={currency}>
                <Part label="First month of rent" amount={money.monthlyRent} currency={currency} />
                {quote ? <Part label="Service fee, only once" amount={quote.tenantFee} currency={currency} /> : <Note>Our service fee is added when you book.</Note>}
              </Stop>
              <Stop Icon={KeyRound} title="When you get the keys" to="To the landlord, after you walk through the home" amount={atKeys > 0 ? atKeys : null} currency={currency}>
                {money.balance > 0 ? <Part label={`${money.upfrontMonths - 1} more ${money.upfrontMonths === 2 ? "month" : "months"} of rent`} amount={money.balance} currency={currency} /> : null}
                {deposit > 0 ? (
                  <>
                    <Part label="Deposit you get back" amount={deposit} currency={currency} />
                    <Note>The landlord returns it within 14 days after you hand back the home. Damage beyond normal wear can be taken from it, with proof.</Note>
                  </>
                ) : money.deposit == null ? <Note>Ask about a deposit before you sign.</Note> : null}
              </Stop>
              <Stop Icon={House} title="While you live there" to={money.laterMonths > 0 ? `Each month, for the other ${months(money.laterMonths)}` : `Rent is covered for ${terms.minTermMonths === 1 ? "the month" : `all ${months(terms.minTermMonths)}`}`}
                amount={money.laterMonths > 0 ? money.monthlyRent : null} currency={currency} last={money.total == null} />
              {money.total != null ? (
                <View style={styles.stop}>
                  <View pointerEvents="none" style={[styles.line, styles.lineEnd]} />
                  <View style={[styles.node, styles.nodeOn]}><Equal size={17} color={colors.white} /></View>
                  <View style={[styles.flex, styles.total]}>
                    <View style={styles.flex}>
                      <AppText variant="bodySmall" weight="semiBold">All together, to move in</AppText>
                      {!quote ? <AppText variant="caption" tone="muted">Before our service fee</AppText> : null}
                    </View>
                    <AmountText amount={money.total} currency={currency} variant="titleSm" tone="primary" style={styles.shrink} />
                  </View>
                </View>
              ) : null}
              {saved > 0 ? <AppText variant="label" weight="semiBold" tone="primary" style={styles.saved}>This lease saves you {saved.toLocaleString("en-US")} {currency} every month.</AppText> : null}

              <View style={styles.protect}>
                <AppText variant="bodySmall" weight="bold" style={styles.center}>NoLSAF stands with you</AppText>
                <View style={styles.trio}>
                  {PROTECTED.map(({ Icon, title, words }) => (
                    <View key={title} accessible style={styles.one}>
                      <Icon size={22} color={colors.primary} />
                      <AppText variant="label" weight="semiBold" style={styles.center}>{title}</AppText>
                      <AppText variant="caption" tone="muted" style={styles.center}>{words}</AppText>
                    </View>
                  ))}
                </View>
                <AppText variant="caption" tone="muted" style={styles.center}>If there is a dispute at move-in, we can hold back your first month’s rent from the landlord.</AppText>
              </View>

              {quote && propertySlug ? (
                <>
                  <Pressable accessibilityRole="button" accessibilityState={{ disabled: downloading, busy: downloading }} disabled={downloading} onPress={() => void download()} style={({ pressed }) => [styles.guide, pressed && styles.pressed]}>
                    <Download size={18} color={colors.primary} />
                    <AppText variant="bodySmall" weight="semiBold" tone="primary">{downloading ? "Opening the guide…" : "Keep this as a PDF"}</AppText>
                  </Pressable>
                  {failed ? <AppText variant="label" tone="warning" accessibilityLiveRegion="polite" style={styles.center}>The guide did not open. Try again.</AppText> : null}
                </>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </SheetModal>
    </>
  );
}

/** One payment on the line: when, to whom, how much, and what is inside it. */
function Stop({ Icon, title, to, amount, currency, first, last, children }: { Icon: typeof House; title: string; to: string; amount: number | null; currency: string; first?: boolean; last?: boolean; children?: ReactNode }) {
  return (
    <View style={styles.stop}>
      <View pointerEvents="none" style={[styles.line, first && styles.lineStart, last && styles.lineEnd]} />
      <View style={[styles.node, first && styles.nodeOn]}><Icon size={17} color={first ? colors.white : colors.primary} /></View>
      <View style={styles.flex}>
        <AppText variant="bodySmall" weight="semiBold">{title}</AppText>
        <AppText variant="label" tone="muted">{to}</AppText>
        {amount != null ? <AmountText amount={amount} currency={currency} variant="titleSm" tone={first ? "primary" : "default"} style={styles.amount} /> : null}
        {children}
      </View>
    </View>
  );
}

function Part({ label, amount, currency }: { label: string; amount: number; currency: string }) {
  return (
    <View style={styles.part}>
      <AppText variant="label" tone="muted" style={styles.flex}>{label}</AppText>
      <AmountText amount={amount} currency={currency} variant="label" weight="semiBold" />
    </View>
  );
}

function Note({ children }: { children: string }) {
  return <AppText variant="caption" tone="muted" style={styles.note}>{children}</AppText>;
}

const styles = StyleSheet.create({
  opener: { minHeight: 48, marginTop: spacing[2], flexDirection: "row", alignItems: "center", gap: spacing[1] },
  pressed: { opacity: 0.72 },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  center: { textAlign: "center" },
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(2, 6, 23, 0.45)" },
  sheet: { maxHeight: "88%", borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md, backgroundColor: colors.card, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingTop: spacing[3], paddingLeft: spacing[4], paddingRight: spacing[2] },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  body: { paddingHorizontal: spacing[4], paddingTop: spacing[3], paddingBottom: spacing[3] },
  stop: { flexDirection: "row", gap: spacing[3], paddingBottom: spacing[4] },
  line: { position: "absolute", left: NODE / 2 - 1, top: 0, bottom: 0, width: 2, backgroundColor: colors.brand[100] },
  lineStart: { top: NODE / 2 },
  lineEnd: { bottom: undefined, height: NODE / 2 },
  node: { width: NODE, height: NODE, borderRadius: NODE / 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.brand[300] },
  nodeOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  amount: { marginTop: spacing[1] },
  part: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingTop: spacing[1] },
  note: { paddingTop: spacing[1] },
  total: { minHeight: NODE, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  saved: { marginLeft: NODE + spacing[3], marginTop: -spacing[2], marginBottom: spacing[3] },
  protect: { gap: spacing[3], borderTopWidth: 1, borderColor: colors.brand[100], paddingVertical: spacing[4] },
  trio: { flexDirection: "row", gap: spacing[2] },
  one: { flex: 1, minWidth: 0, alignItems: "center", gap: spacing[1] },
  guide: { minHeight: 46, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing[2], borderWidth: 1.5, borderColor: colors.primary, borderRadius: radius.sm }
});
