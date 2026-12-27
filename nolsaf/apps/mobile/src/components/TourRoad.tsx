import { CarFront } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, spacing } from "../theme";
import { roadTurn } from "../tours/tourStops";
import { AppText } from "./AppText";

/** The middle of the line, from the top. */
const RAIL = 14;
const CAR = 24;
const DOT = 10;
/** Where a place's dot sits, from the left of its name. */
const AT = 12;
const BEND = 14;

type Props = {
  places: string[];
  /** The place the car stands at; one past the last is the button. */
  step: number;
  onPlace: (index: number) => void;
  /** From the right side to the middle of the button the road ends in. */
  end: number;
  /** Free space between this and the button. */
  gap: number;
};

/** The places on a road that bends down into the button below, with a car that drives along it. */
export function TourRoad({ places, step, onPlace, end, gap }: Props) {
  const still = useReducedMotion();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [starts, setStarts] = useState<number[]>([]);
  const gone = useRef(new Animated.Value(0)).current;
  const seen = useRef(new Animated.Value(1)).current;
  const was = useRef<number | null>(null);

  const long = Math.max(1, size.width - end - BEND - AT);
  const down = Math.max(1, size.height + gap - RAIL - BEND);
  const { full, inputRange, x, y } = useMemo(() => roadTurn(long, BEND, Math.max(1, down - 8)), [down, long]);
  const ready = size.width > 0 && places.every((_, i) => starts[i] != null);
  const to = step >= places.length ? full : starts[step] ?? 0;

  useEffect(() => {
    if (!ready) return;
    const last = was.current;
    was.current = step;
    if (last == null || still) { gone.setValue(to); seen.setValue(1); return; }
    // Back at the first place it appears there; it never drives backwards the whole way.
    const move = last > step && last >= places.length
      ? Animated.sequence([
        Animated.timing(seen, { toValue: 0, duration: 180, useNativeDriver: true }),
        Animated.timing(gone, { toValue: to, duration: 0, useNativeDriver: true }),
        Animated.timing(seen, { toValue: 1, duration: 260, useNativeDriver: true })
      ])
      : Animated.parallel([
        Animated.timing(seen, { toValue: 1, duration: 120, useNativeDriver: true }),
        Animated.timing(gone, { toValue: to, duration: 900, easing: Easing.inOut(Easing.cubic), useNativeDriver: true })
      ]);
    move.start();
    return () => move.stop();
  }, [gone, places.length, ready, seen, step, still, to]);

  const bend = (color: string, wide: number) => (
    <Svg width={BEND + 4} height={BEND + down}>
      <Path d={`M 0 2 Q ${BEND} 2 ${BEND} ${BEND + 2} V ${BEND + down}`} stroke={color} strokeWidth={wide} fill="none" />
    </Svg>
  );
  const corner = { left: AT + long, top: RAIL - 2 };
  return (
    <View onLayout={({ nativeEvent: { layout } }) => setSize((old) => old.width === layout.width && old.height === layout.height ? old : { width: layout.width, height: layout.height })}>
      {ready ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View style={[styles.line, { width: long }]} />
          <View style={[styles.corner, corner]}>{bend(colors.brand[100], 2)}</View>
          <View style={[styles.trail, { width: long }]}>
            <Animated.View style={[styles.green, { width: long, transform: [{ translateX: gone.interpolate({ inputRange: [0, long], outputRange: [-long, 0], extrapolate: "clamp" }) }] }]} />
          </View>
          <Animated.View style={[styles.corner, corner, { opacity: gone.interpolate({ inputRange: [long, full], outputRange: [0, 1], extrapolate: "clamp" }) }]}>{bend(colors.primary, 3)}</Animated.View>
        </View>
      ) : null}
      <View accessibilityRole="radiogroup" accessibilityLabel="Where the tours go" style={[styles.places, { marginRight: end + BEND }]}>
        {places.map((name, i) => {
          const on = i === step;
          return (
            <Pressable key={name} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onPlace(i)} style={styles.place}
              onLayout={({ nativeEvent: { layout } }) => setStarts((old) => { if (old[i] === layout.x) return old; const next = [...old]; next[i] = layout.x; return next; })}>
              <View style={[styles.dot, i <= step && styles.dotOn]} />
              <AppText variant="label" weight="medium" tone={on ? "primary" : "muted"} numberOfLines={1} maxFontSizeMultiplier={1.2}>{name}</AppText>
            </Pressable>
          );
        })}
      </View>
      {ready ? (
        <Animated.View pointerEvents="none" style={[styles.car, { opacity: seen, transform: [{ translateX: gone.interpolate({ inputRange, outputRange: x, extrapolate: "clamp" }) }, { translateY: gone.interpolate({ inputRange, outputRange: y, extrapolate: "clamp" }) }] }]}>
          <CarFront color={colors.white} size={14} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { position: "absolute", left: AT, top: RAIL - 1, height: 2, backgroundColor: colors.brand[100] },
  trail: { position: "absolute", left: AT, top: RAIL - 1.5, height: 3, overflow: "hidden" },
  green: { height: 3, backgroundColor: colors.primary },
  corner: { position: "absolute" },
  places: { flexDirection: "row", justifyContent: "space-between", gap: spacing[2] },
  place: { flexShrink: 1, minHeight: 50, paddingTop: RAIL * 2 },
  dot: { position: "absolute", left: AT - DOT / 2, top: RAIL - DOT / 2, width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 2, borderColor: colors.brand[200], backgroundColor: colors.white },
  dotOn: { borderColor: colors.primary, backgroundColor: colors.primary },
  car: { position: "absolute", left: AT - CAR / 2, top: RAIL - CAR / 2, width: CAR, height: CAR, borderRadius: CAR / 2, borderWidth: 2, borderColor: colors.white, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary }
});
