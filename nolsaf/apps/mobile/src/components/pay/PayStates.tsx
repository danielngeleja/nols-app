import { Check, type LucideIcon } from "lucide-react-native";
import { type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { MNO_PROVIDER_LABELS } from "../../payments";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../AppText";
import { CodeText } from "../CodeText";
import { clock } from "./payWords";
import type { PayFields } from "./usePayFields";
import { BANKS, type Channel, PAYMENT_WAIT_SECONDS, WALLETS } from "./ways";

const SAID: Record<Channel, { title: string; text: string; steps: [string, string] }> = {
  MNO: { title: "Look at your phone", text: "Enter your PIN on the request we sent.", steps: ["Request sent", "Approve it with your PIN"] },
  BANK: { title: "Your bank is confirming", text: "We sent your code to the bank.", steps: ["Code sent", "The bank confirms"] },
  CARD: { title: "Checking your card", text: "It usually takes a few seconds.", steps: ["Card given", "Your bank checks it"] }
};
const SIZE = 148, R = 68, ROUND = 2 * Math.PI * R;

/** While a payment waits for its answer: the time left runs around the clock, and the steps say what comes next. */
export function PayWaiting({ fields, seconds, reference, end = "Booked" }: { fields: PayFields; seconds: number; reference: string | null; end?: string }) {
  const { channel, provider, phone, bankCode } = fields, { title, text, steps } = SAID[channel];
  const bank = BANKS.find((one) => one.code === bankCode);
  const logo = channel === "MNO" ? WALLETS.find((one) => one.id === provider)?.logo : channel === "BANK" ? bank?.logo : null;
  const from = channel === "MNO" ? provider ? `${MNO_PROVIDER_LABELS[provider]}, +255 ${phone.replace(/^0/, "")}` : "" : channel === "BANK" ? bank?.name ?? "" : "";
  // Nothing was sent until the payment has a reference.
  const sent = channel === "CARD" || Boolean(reference);
  return (
    <View style={styles.wait}>
      <View accessible accessibilityLabel={`${clock(seconds)} left`} style={styles.ring}>
        <Svg width={SIZE} height={SIZE} style={styles.ringArt}>
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={colors.brand[50]} strokeWidth={8} fill="none" />
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={colors.primary} strokeWidth={8} strokeLinecap="round" fill="none" strokeDasharray={`${ROUND} ${ROUND}`} strokeDashoffset={ROUND * (1 - Math.max(0, Math.min(1, seconds / PAYMENT_WAIT_SECONDS)))} />
        </Svg>
        {logo ? <Image source={logo} resizeMode="contain" style={styles.logo} accessibilityIgnoresInvertColors /> : null}
        <AppText variant="headline" weight="extraBold" tone="primary" style={styles.clock}>{clock(seconds)}</AppText>
      </View>
      <View accessibilityLiveRegion="polite" style={styles.middle}>
        <AppText accessibilityRole="header" variant="title" weight="extraBold" style={styles.center}>{sent ? title : "Sending your request"}</AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.center}>{text} Stay on this page.</AppText>
        {from ? <AppText variant="bodySmall" weight="bold" style={styles.center}>{from}</AppText> : null}
      </View>
      <View style={styles.steps}>
        {[steps[0], steps[1], end].map((name, n) => {
          const done = n === 0 && sent, now = sent ? n === 1 : n === 0;
          return (
            <View key={name} style={styles.step}>
              {n < 2 ? <View style={[styles.thread, done && styles.threadDone]} /> : null}
              <View style={[styles.dot, done && styles.dotDone, now && styles.dotNow]}>{done ? <Check color={colors.white} size={12} strokeWidth={3.4} /> : now ? <View style={styles.core} /> : null}</View>
              <AppText variant="bodySmall" weight={now ? "bold" : "regular"} tone={done || now ? "default" : "muted"}>{name}</AppText>
            </View>
          );
        })}
      </View>
      {reference ? <View style={styles.ref}><AppText variant="caption" tone="soft">Reference</AppText><CodeText variant="caption" tone="soft" value={reference} maxLines={1} style={styles.shrink} /></View> : null}
    </View>
  );
}

/** How a payment ended: paid with its code, or why there is nothing to pay. */
export function PayEnd({ Icon = Check, late, title, text, code, codeNote, children }: { Icon?: LucideIcon; /** It did not end well. */ late?: boolean; title: string; text: string; code?: string | null; codeNote?: string; children?: ReactNode }) {
  return (
    <View style={styles.end}>
      <View style={[styles.mark, late && styles.markLate]}><Icon color={colors.white} size={28} strokeWidth={late ? 2.2 : 3.2} /></View>
      <View accessibilityLiveRegion="polite" style={styles.middle}>
        <AppText accessibilityRole="header" variant="title" weight="extraBold" style={styles.center}>{title}</AppText>
        <AppText variant="bodySmall" tone="muted" style={styles.center}>{text}</AppText>
      </View>
      {code ? <View style={styles.code}><AppText variant="label" tone="muted">{codeNote}</AppText><CodeText value={code} variant="title" weight="extraBold" tone="primary" maxLines={1} /></View> : null}
      {children ? <View style={styles.after}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  middle: { alignItems: "center", gap: 4 },
  shrink: { flexShrink: 1 },
  wait: { alignItems: "center", gap: spacing[4], paddingVertical: spacing[2] },
  ring: { width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center", gap: 4 },
  ringArt: { position: "absolute", top: 0, left: 0, transform: [{ rotate: "-90deg" }] },
  logo: { width: 62, height: 34 },
  clock: { fontVariant: ["tabular-nums"] },
  steps: { alignSelf: "center" },
  step: { minHeight: 38, flexDirection: "row", alignItems: "flex-start", gap: spacing[3] },
  thread: { position: "absolute", left: 10, top: 22, bottom: 0, width: 2, backgroundColor: "#c8e0d8" },
  threadDone: { backgroundColor: colors.primary },
  dot: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#c8e0d8", backgroundColor: colors.white },
  dotDone: { borderColor: colors.primary, backgroundColor: colors.primary },
  dotNow: { borderColor: colors.primary },
  core: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  ref: { maxWidth: "100%", flexDirection: "row", alignItems: "baseline", gap: 6 },
  end: { alignItems: "center", gap: spacing[4], paddingTop: spacing[2] },
  mark: { width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  markLate: { backgroundColor: "#b4602f" },
  code: { alignSelf: "stretch", alignItems: "center", gap: 2, paddingVertical: spacing[3], paddingHorizontal: spacing[3], borderRadius: radius.sm, backgroundColor: colors.brand[50] },
  after: { alignSelf: "stretch", gap: spacing[3] }
});
