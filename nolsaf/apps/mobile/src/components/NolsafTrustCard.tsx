import { ChevronRight, Lock } from "lucide-react-native";
import { ReactNode, useEffect, useRef } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { colors, radius, spacing } from "../theme";
import type { NolsafTrust } from "../tours";
import { AppText } from "./AppText";
import { NolsafLogoMark } from "./NolsafLogoMark";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const RING = 88;
const STROKE = 8;
const R = (RING - STROKE) / 2;
const CIRC = 2 * Math.PI * R;

const TONE: Record<NolsafTrust["label"], string> = {
  Exceptional: colors.primary,
  Strong: colors.primary,
  Good: "#0f766e",
  Building: "#b45309",
  New: colors.brand[300]
};

const LINE: Record<NolsafTrust["label"], string> = {
  Exceptional: "NoLSAF stands fully behind this trip.",
  Strong: "NoLSAF trusts this trip and its operator.",
  Good: "NoLSAF has checked this trip and its operator.",
  Building: "Checked by NoLSAF, still earning trust from travellers.",
  New: "Verified by NoLSAF. The score appears after 3 finished trips."
};

/**
 * Where NoLSAF stands on a trip, said in one look: a ring, a number, one word.
 * The score comes from the API (lib/nolsafTrust.ts); this card only draws it.
 * Sits right above "Book this trip" so the price and the reason to trust it are read together.
 */
export function NolsafTrustCard({ trust, operator }: { trust: NolsafTrust; operator?: { name: string; logo?: ReactNode; onPress: () => void } }) {
  const fill = useRef(new Animated.Value(0)).current;
  const isNew = trust.score == null;
  const pct = isNew ? 0 : Math.max(0, Math.min(100, trust.score as number)) / 100;
  const tone = TONE[trust.label];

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
  const word = isNew ? "New on NoLSAF" : trust.label;

  return (
    <View style={styles.card} accessible accessibilityLabel={isNew ? `NoLSAF trust: new on NoLSAF. ${LINE.New}` : `NoLSAF trust ${trust.score} out of 100, ${trust.label}`}>
      <View style={styles.top}>
        <View style={styles.ring}>
          <Svg width={RING} height={RING}>
            <Circle cx={RING / 2} cy={RING / 2} r={R} stroke={colors.brand[50]} strokeWidth={STROKE} fill="none" strokeDasharray={isNew ? "4 6" : undefined} />
            {!isNew ? (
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
            {isNew ? (
              <NolsafLogoMark color={colors.primary} width={30} height={30} />
            ) : (
              <>
                <AppText variant="headline" weight="extraBold" style={{ color: tone }}>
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
          <View style={styles.brandRow}>
            {!isNew ? <NolsafLogoMark color={colors.primary} width={14} height={14} /> : null}
            <AppText variant="caption" weight="extraBold" tone="primary">
              NoLSAF trust
            </AppText>
          </View>
          <AppText variant="title" weight="extraBold" style={{ color: isNew ? colors.ink : tone }}>
            {word}
          </AppText>
          <AppText variant="caption" tone="muted">
            {LINE[trust.label]}
          </AppText>
        </View>
      </View>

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
  outOf: { marginTop: -4 },
  words: { flex: 1, minWidth: 0, gap: 2 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 5 },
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
