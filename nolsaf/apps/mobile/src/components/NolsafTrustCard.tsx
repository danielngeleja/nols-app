import { Check, ChevronRight, Lock } from "lucide-react-native";
import { ReactNode, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { colors, radius, spacing } from "../theme";
import type { NolsafTrust } from "../tours";
import { AppText } from "./AppText";
import { NolsafLogoMark } from "./NolsafLogoMark";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const RING = 76;
const STROKE = 7;
const R = (RING - STROKE) / 2;
const CIRC = 2 * Math.PI * R;
/** The small ring of one check that is not full. */
const MARK = 22;
const MARK_R = 9;
const MARK_CIRC = 2 * Math.PI * MARK_R;

/** The parts the score is built from, in the order a traveller reads them, with their most points. */
const PARTS: Array<{ key: "review" | "licences" | "plan" | "level" | "travellers"; label: string; max: number }> = [
  { key: "review", label: "NoLSAF review", max: 20 },
  { key: "licences", label: "Park licences", max: 15 },
  { key: "plan", label: "Trip plan", max: 15 },
  { key: "level", label: "Operator level", max: 20 },
  { key: "travellers", label: "Traveller reviews", max: 30 }
];

/** Low reads red, middle amber, strong green: the same rule for the ring and every check. */
function toneFor(ratio: number) {
  if (ratio < 0.4) return colors.danger;
  if (ratio < 0.6) return colors.warning;
  return colors.primary;
}

/** One stop under the score: everything stands on the line that leaves the ring. */
function Stop({ mark, last, children }: { mark: ReactNode; last?: boolean; children: ReactNode }) {
  return <View style={styles.stop}><View style={styles.rail}><View style={[styles.thread, last && styles.threadEnd]} />{mark}</View><View style={styles.answer}>{children}</View></View>;
}

/**
 * Where NoLSAF stands on a trip, as one line: the NoLSAF Trust Score, the checks it is built from,
 * the payment NoLSAF holds, and the operator who runs the trip, with what they want to say.
 * Traveller reviews show as the check still to come until a finished trip is rated. The score
 * comes from the API (lib/nolsafTrust.ts); this card only draws it.
 */
export function NolsafTrustCard({ trust, operator, note }: { trust: NolsafTrust; /** What the operator wants to say, under their name. */ note?: string | null; operator?: { name: string; logo?: ReactNode; onPress: () => void } }) {
  const [noteOpen, setNoteOpen] = useState(false);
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
          <AppText variant="label" weight="semiBold" tone="muted">
            NoLSAF Trust Score
          </AppText>
          <AppText variant="title" weight="bold" style={{ color: checking ? colors.ink : tone }}>
            {word}
          </AppText>
          {/* With the checks on the line below, the sentence would only repeat them. */}
          {parts ? null : <AppText variant="label" tone="muted">{line}</AppText>}
        </View>
      </View>

      <View>
        {parts ? PARTS.map(({ key, label, max }) => {
          const got = parts[key], ratio = got == null ? 0 : Math.max(0, Math.min(1, got / max)), full = ratio === 1;
          return (
            <Stop key={key} mark={full ? <View style={[styles.mark, styles.markFull]}><Check color={colors.white} size={13} strokeWidth={3.2} /></View> : (
              <View style={styles.mark}>
                <Svg width={MARK} height={MARK}>
                  <Circle cx={MARK / 2} cy={MARK / 2} r={MARK_R} stroke={colors.brand[100]} strokeWidth={4} fill="none" />
                  {got ? <Circle cx={MARK / 2} cy={MARK / 2} r={MARK_R} stroke={toneFor(ratio)} strokeWidth={4} fill="none" strokeDasharray={`${MARK_CIRC * ratio} ${MARK_CIRC}`} transform={`rotate(-90 ${MARK / 2} ${MARK / 2})`} /> : null}
                </Svg>
              </View>
            )}>
              <View accessible accessibilityLabel={got == null ? `${label}: comes after the first finished trips` : `${label}: ${got} of ${max}`} style={styles.check}>
                <AppText variant="bodySmall" weight="medium" tone={got == null ? "muted" : "default"} style={styles.flex}>{label}</AppText>
                {got == null ? <AppText variant="label" tone="muted">Not yet</AppText> : <AppText variant="bodySmall" weight="bold" style={{ color: toneFor(ratio) }}>{got}<AppText variant="label" tone="muted">/{max}</AppText></AppText>}
              </View>
            </Stop>
          );
        }) : null}
        <Stop last={!operator} mark={<View style={[styles.mark, styles.markFull]}><Lock color={colors.white} size={12} strokeWidth={2.6} /></View>}>
          <AppText variant="bodySmall" weight="medium" style={styles.held}>NoLSAF holds your payment until your trip starts</AppText>
        </Stop>
        {operator ? (
          <Stop last mark={operator.logo ?? <View style={[styles.mark, styles.markFull]} />}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Run by ${operator.name}, see the operator`} onPress={operator.onPress} style={({ pressed }) => [styles.operator, pressed && styles.pressed]}>
              <View style={styles.flex}>
                <AppText variant="label" tone="muted">Run by</AppText>
                <AppText variant="bodySmall" weight="bold" numberOfLines={2}>{operator.name}</AppText>
              </View>
              <ChevronRight color={colors.primary} size={18} />
            </Pressable>
          </Stop>
        ) : null}
        {note?.trim() ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Note from the operator: ${note.trim()}`} onPress={() => setNoteOpen((open) => !open)} style={styles.note}>
            <View style={styles.tip} />
            <AppText variant="bodySmall" numberOfLines={noteOpen ? undefined : 4}>{note.trim()}</AppText>
          </Pressable>
        ) : null}
      </View>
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
    padding: spacing[4]
  },
  top: { flexDirection: "row", alignItems: "center", gap: spacing[4] },
  ring: { width: RING, height: RING },
  ringCenter: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  outOf: { marginTop: -2 },
  words: { flex: 1, minWidth: 0, gap: 2 },
  // Every stop stands under the middle of the ring.
  stop: { flexDirection: "row", gap: spacing[4] },
  rail: { width: RING, alignItems: "center", paddingTop: 7 },
  thread: { position: "absolute", top: 0, bottom: 0, width: 2, backgroundColor: colors.brand[200] },
  threadEnd: { bottom: undefined, height: 16 },
  answer: { flex: 1, minWidth: 0 },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.white },
  markFull: { backgroundColor: colors.primary },
  check: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  held: { paddingTop: 8, paddingBottom: 9 },
  operator: { minHeight: 50, flexDirection: "row", alignItems: "center", gap: spacing[2] },
  // The operator speaks: the tip points at their logo.
  note: { marginTop: spacing[2], borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, backgroundColor: colors.brand[50] },
  tip: { position: "absolute", top: -6, left: RING / 2 - 7, width: 14, height: 14, borderRadius: 2, backgroundColor: colors.brand[50], transform: [{ rotate: "45deg" }] }
});
