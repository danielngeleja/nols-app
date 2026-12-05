import { ChevronRight, Lock } from "lucide-react-native";
import { ReactNode, useEffect, useRef } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { colors, radius, spacing } from "../theme";
import type { NolsafTrust } from "../tours";
import { AppText } from "./AppText";
import { NolsafLogoMark } from "./NolsafLogoMark";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const RING = 84;
const STROKE = 8;
const R = (RING - STROKE) / 2;
const CIRC = 2 * Math.PI * R;
const DASHES = 14;

/** The parts the score is built from, in the order a traveller reads them, with their most points. */
const PARTS: Array<{ key: "review" | "licences" | "plan" | "level" | "travellers"; label: string; max: number }> = [
  { key: "review", label: "NoLSAF review", max: 20 },
  { key: "licences", label: "Park licences", max: 15 },
  { key: "plan", label: "Trip plan", max: 15 },
  { key: "level", label: "Operator level", max: 20 },
  { key: "travellers", label: "Traveller reviews", max: 30 }
];

/** Low reads red, middle amber, strong green: the same rule for the ring and every bar. */
function toneFor(ratio: number) {
  if (ratio < 0.4) return colors.danger;
  if (ratio < 0.6) return colors.warning;
  return colors.primary;
}

/**
 * Where NoLSAF stands on a trip: a ring with the NoLSAF Trust Score, one word, and the parts it
 * is built from. A verified operator has a score from day one; traveller reviews show as the
 * part still to come until a finished trip is rated. The score comes from the API
 * (lib/nolsafTrust.ts); this card only draws it.
 */
export function NolsafTrustCard({ trust, operator }: { trust: NolsafTrust; operator?: { name: string; logo?: ReactNode; onPress: () => void } }) {
  const fill = useRef(new Animated.Value(0)).current;
  const checking = trust.score == null;
  const pct = checking ? 0 : Math.max(0, Math.min(100, trust.score as number)) / 100;
  const tone = toneFor(pct);
  const parts = trust.parts ?? null;
  const reviewed = parts?.travellers != null;

  useEffect(() => {
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) fill.setValue(pct);
      else Animated.timing(fill, { toValue: pct, duration: 1100, delay: 150, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    });
    return () => {
      cancelled = true;
    };
  }, [pct, fill]);

  const dashOffset = fill.interpolate({ inputRange: [0, 1], outputRange: [CIRC, 0] });
  // No number yet: NoLSAF has not finished its checks, or an older API has not sent one.
  const word = checking ? "Score coming" : trust.label;
  const line = checking
    ? "NoLSAF is building this operator's score."
    : reviewed
      ? "Built from NoLSAF checks and traveller reviews."
      : "Built from what NoLSAF checked on this operator and this trip.";

  return (
    <View style={styles.card}>
      <View style={styles.top} accessible accessibilityLabel={checking ? `NoLSAF Trust Score: ${line}` : `NoLSAF Trust Score ${trust.score} out of 100, ${trust.label}. ${line}`}>
        <View style={styles.ring}>
          <Svg width={RING} height={RING}>
            <Circle cx={RING / 2} cy={RING / 2} r={R} stroke={colors.brand[50]} strokeWidth={STROKE} fill="none" strokeDasharray={checking ? "4 6" : undefined} />
            {!checking ? (
              <AnimatedCircle
                cx={RING / 2}
                cy={RING / 2}
                r={R}
                stroke={tone}
                strokeWidth={STROKE}
                strokeLinecap="round"
                fill="none"
                strokeDasharray={`${CIRC} ${CIRC}`}
                strokeDashoffset={dashOffset}
                transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
              />
            ) : null}
          </Svg>
          <View style={styles.ringCenter}>
            {checking ? (
              <NolsafLogoMark color={colors.primary} width={28} height={28} />
            ) : (
              <>
                <AppText variant="title" weight="extraBold" style={{ color: tone }}>
                  {trust.score}
                </AppText>
                <AppText variant="caption" tone="soft" style={styles.outOf}>
                  of 100
                </AppText>
              </>
            )}
          </View>
        </View>

        <View style={styles.words}>
          <AppText variant="caption" weight="bold" tone="primary">
            NoLSAF Trust Score
          </AppText>
          <AppText variant="titleSm" weight="bold" style={{ color: checking ? colors.ink : tone }}>
            {word}
          </AppText>
          <AppText variant="caption" tone="muted">
            {line}
          </AppText>
        </View>
      </View>

      {parts ? (
        <View style={styles.parts}>
          {PARTS.map((p) => {
            const got = parts[p.key];
            if (got == null) {
              return (
                <View key={p.key} style={styles.part} accessible accessibilityLabel={`${p.label}: comes after the first finished trips`}>
                  <AppText variant="caption" tone="soft" numberOfLines={1} style={styles.partLabel}>
                    {p.label}
                  </AppText>
                  <View style={styles.dashes}>
                    {Array.from({ length: DASHES }, (_, i) => (
                      <View key={i} style={styles.dash} />
                    ))}
                  </View>
                  <AppText variant="caption" weight="semiBold" tone="soft" style={styles.partValue}>
                    Next
                  </AppText>
                </View>
              );
            }
            const ratio = Math.max(0, Math.min(1, got / p.max));
            const barTone = toneFor(ratio);
            return (
              <View key={p.key} style={styles.part} accessible accessibilityLabel={`${p.label}: ${got} of ${p.max}`}>
                <AppText variant="caption" numberOfLines={1} style={styles.partLabel}>
                  {p.label}
                </AppText>
                <View style={styles.bar}>
                  <View style={[styles.barFill, { width: `${ratio * 100}%`, backgroundColor: barTone }]} />
                </View>
                <AppText variant="caption" weight="semiBold" tone="soft" style={styles.partValue}>
                  {got}/{p.max}
                </AppText>
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={styles.promise}>
        <Lock color={colors.primary} size={13} />
        <AppText variant="caption" tone="muted" style={styles.flex}>
          Your payment is held by NoLSAF until your trip starts.
        </AppText>
      </View>

      {operator ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Run by ${operator.name}, see the operator`} onPress={operator.onPress} style={({ pressed }) => [styles.operator, pressed && styles.pressed]}>
          {operator.logo}
          <AppText variant="caption" tone="soft">
            Run by
          </AppText>
          <AppText variant="caption" weight="bold" numberOfLines={1} style={styles.flex}>
            {operator.name}
          </AppText>
          <ChevronRight color={colors.softText} size={16} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.8 },
  card: {
    borderRadius: radius.lg,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing[4],
    gap: spacing[3]
  },
  top: { flexDirection: "row", alignItems: "center", gap: spacing[4] },
  ring: { width: RING, height: RING },
  ringCenter: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  outOf: { marginTop: -2 },
  words: { flex: 1, minWidth: 0, gap: 2 },
  parts: { gap: spacing[2] },
  part: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  partLabel: { width: 108 },
  bar: { flex: 1, height: 6, borderRadius: radius.full, backgroundColor: colors.brand[50], overflow: "hidden" },
  barFill: { height: "100%", borderRadius: radius.full },
  dashes: { flex: 1, height: 6, flexDirection: "row", gap: 3 },
  dash: { flex: 1, borderRadius: 2, backgroundColor: colors.brand[100] },
  partValue: { width: 38, textAlign: "right" },
  promise: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderRadius: radius.md,
    backgroundColor: colors.brand[50],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2]
  },
  operator: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing[3]
  }
});
