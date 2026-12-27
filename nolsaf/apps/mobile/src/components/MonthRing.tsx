import { Key, Minus, Plus } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Path, Text as SvgText } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { formatStayDay, leaseEnd } from "../properties/longStayDates";
import { partAt, PartState, partState, ringMonths, touchMonth } from "../properties/monthRing";
import { colors, fonts, radius, spacing } from "../theme";
import { AppText } from "./AppText";

const SIZE = 252;
const BAND = 30;
const R = SIZE / 2 - BAND / 2 - 1;
const INK: Record<PartState, { band: string; word: string }> = {
  free: { band: colors.brand[50], word: colors.brand[700] },
  closed: { band: colors.surface, word: colors.brand[200] },
  on: { band: colors.primary, word: colors.white },
  twice: { band: colors.brand[800], word: colors.white },
  end: { band: colors.success, word: colors.white }
};

function point(turn: number, r: number) {
  const angle = (turn * 30 - 90) * (Math.PI / 180);
  return { x: SIZE / 2 + r * Math.cos(angle), y: SIZE / 2 + r * Math.sin(angle) };
}
const PARTS = Array.from({ length: 12 }, (_, i) => {
  const from = point(i + 0.035, R);
  const to = point(i + 0.965, R);
  return { d: `M${from.x} ${from.y}A${R} ${R} 0 0 1 ${to.x} ${to.y}`, word: point(i + 0.5, R) };
});

/** The lease as a year: touch the last month and the green runs round to it. */
export function MonthRing({ moveIn, term, min, max, disabled, onChange }: {
  moveIn: string; term: number; min: number; max: number; disabled?: boolean; onChange: (term: number) => void;
}) {
  const still = useReducedMotion();
  const [shown, setShown] = useState(term);
  const names = useMemo(() => ringMonths(moveIn), [moveIn]);
  useEffect(() => {
    if (shown === term) return;
    const timer = setTimeout(() => setShown(still ? term : shown + Math.sign(term - shown)), still ? 0 : 40);
    return () => clearTimeout(timer);
  }, [shown, still, term]);
  const fixed = min === max;
  const step = (by: number) => { const next = term + by; if (!disabled && next >= min && next <= max) onChange(next); };
  const words = `${term} ${term === 1 ? "month" : "months"}`;
  const end = formatStayDay(leaseEnd(moveIn, term));
  return (
    <View style={styles.root}>
      <Pressable accessibilityRole={fixed ? "text" : "adjustable"} accessibilityLabel="Length of your stay" accessibilityValue={{ text: `${words}, until ${end}` }}
        accessibilityActions={fixed ? undefined : [{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) => step(nativeEvent.actionName === "increment" ? 1 : -1)}
        disabled={disabled || fixed}
        onPress={({ nativeEvent }) => {
          const part = partAt(nativeEvent.locationX, nativeEvent.locationY, SIZE, BAND);
          if (part != null) onChange(touchMonth(part, term, min, max));
        }} style={styles.ring}>
        <View pointerEvents="none">
          <Svg width={SIZE} height={SIZE}>
            {PARTS.map((part, i) => <Path key={i} d={part.d} fill="none" stroke={INK[partState(i, shown, max)].band} strokeWidth={BAND} />)}
            {PARTS.map((part, i) => (
              <SvgText key={i} x={part.word.x} y={part.word.y + 4} textAnchor="middle" fontSize={12} fontFamily={fonts.medium} fill={INK[partState(i, shown, max)].word}>{names[i]}</SvgText>
            ))}
          </Svg>
          <View style={styles.middle}>
            <Key size={22} color={colors.primary} />
            <AppText variant="title" weight="bold" maxFontSizeMultiplier={1.2}>{words}</AppText>
            <AppText variant="label" tone="muted" maxFontSizeMultiplier={1.2}>until {end}</AppText>
          </View>
        </View>
      </Pressable>
      {fixed ? <AppText variant="label" tone="muted">The owner lets this home for {words}.</AppText> : (
        <View style={styles.steps}>
          <Step label="One month less" Icon={Minus} off={disabled || term <= min} onPress={() => step(-1)} />
          <AppText variant="label" tone="muted" style={styles.range}>{`From ${min} to ${max} months`}</AppText>
          <Step label="One month more" Icon={Plus} off={disabled || term >= max} onPress={() => step(1)} />
        </View>
      )}
    </View>
  );
}

function Step({ label, Icon, off, onPress }: { label: string; Icon: typeof Plus; off?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: Boolean(off) }} disabled={off} hitSlop={6} onPress={onPress} style={[styles.step, off && styles.off]}>
      <Icon size={18} color={colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: "center", gap: spacing[3] },
  ring: { width: SIZE, height: SIZE },
  middle: { ...StyleSheet.absoluteFill, padding: BAND + 12, alignItems: "center", justifyContent: "center", gap: 2 },
  steps: { flexDirection: "row", alignItems: "center", gap: spacing[3] },
  range: { minWidth: 130, textAlign: "center" },
  step: { width: 36, height: 36, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.brand[200], alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.35 }
});
