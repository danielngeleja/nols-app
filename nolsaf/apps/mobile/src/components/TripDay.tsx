import { useIsFocused } from "@react-navigation/native";
import type { LucideIcon } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

const MARK = 40, LIFT = 30, SUN = 10;
const STEPS = Array.from({ length: 17 }, (_, i) => i / 16);
/** How high the day stands at `t`: low in the morning and at night, high at noon. */
const lift = (t: number) => LIFT * (1 - (2 * t - 1) ** 2);

export type DayStop = { Icon: LucideIcon; label: string; value: string };
export type TripFact = { big: string; small: string };

/** A day of the trip, from the road to the bed, standing on what the whole trip is: its length, its group and its price. */
export function TripDay({ stops, facts }: { stops: DayStop[]; facts: TripFact[] }) {
  const still = useReducedMotion(), focused = useIsFocused();
  const [width, setWidth] = useState(0);
  const go = useRef(new Animated.Value(0)).current;
  const many = stops.length, from = many ? width / many / 2 : 0, long = width - from * 2;
  const at = (t: number) => ({ x: from + long * t, y: MARK / 2 + LIFT - lift(t) });
  const arc = useMemo(() => `M${Array.from({ length: 33 }, (_, i) => { const { x, y } = at(i / 32); return `${x.toFixed(1)} ${y.toFixed(1)}`; }).join("L")}`, [from, long]); // eslint-disable-line react-hooks/exhaustive-deps
  const moves = many > 1 && width > 0 && focused && !still;
  useEffect(() => {
    if (!moves) return;
    go.setValue(0);
    const run = Animated.loop(Animated.sequence([Animated.timing(go, { toValue: 1, duration: 4200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }), Animated.delay(1600)]));
    run.start();
    return () => run.stop();
  }, [go, moves]);
  return (
    <View>
      {many ? (
        <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.day}>
          {many > 1 && width ? (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Svg width={width} height={MARK + LIFT}><Path d={arc} stroke={colors.brand[200]} strokeWidth={2.5} strokeLinecap="round" fill="none" /></Svg>
              {moves ? <Animated.View style={[styles.sun, { transform: [
                { translateX: go.interpolate({ inputRange: [0, 1], outputRange: [at(0).x - SUN / 2, at(1).x - SUN / 2] }) },
                { translateY: go.interpolate({ inputRange: STEPS, outputRange: STEPS.map((t) => at(t).y - SUN / 2) }) }
              ] }]} /> : null}
            </View>
          ) : null}
          {stops.map(({ Icon, label, value }, i) => (
            <View key={label} accessible accessibilityLabel={`${label}: ${value}`} style={[styles.stop, { paddingTop: many > 1 ? LIFT - lift(i / (many - 1)) : 0 }]}>
              <View style={styles.mark}><Icon color={colors.white} size={19} /></View>
              <AppText variant="label" tone="muted" style={styles.label}>{label}</AppText>
              <AppText variant="bodySmall" weight="bold" style={styles.center}>{value}</AppText>
            </View>
          ))}
        </View>
      ) : null}
      {facts.length ? (
        <View style={[styles.ground, many > 0 && styles.groundUnder]}>
          <View style={styles.road} />
          {facts.map(({ big, small }) => (
            <View key={small} accessible accessibilityLabel={`${big}, ${small}`} style={styles.fact}>
              <View style={styles.dot} />
              <AppText variant="body" weight="extraBold" tone="primary" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.center}>{big}</AppText>
              <AppText variant="label" tone="muted" numberOfLines={1} style={styles.center}>{small}</AppText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  day: { flexDirection: "row" },
  sun: { position: "absolute", left: 0, top: 0, width: SUN, height: SUN, borderRadius: SUN / 2, backgroundColor: colors.primary },
  stop: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 5 },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  label: { marginTop: 6 },
  // The road runs from one edge of the card to the other, and the facts are its stops.
  ground: { flexDirection: "row", marginHorizontal: -spacing[4] },
  groundUnder: { marginTop: spacing[4] },
  road: { position: "absolute", left: 0, right: 0, top: 5, height: 2, backgroundColor: colors.brand[200] },
  fact: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 6 },
  dot: { width: 12, height: 12, borderRadius: 6, marginBottom: 7, borderWidth: 3, borderColor: colors.primary, backgroundColor: colors.white }
});
