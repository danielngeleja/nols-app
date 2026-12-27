import { Bus, Car, Crown, Footprints, type LucideIcon, Motorbike } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, PanResponder, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, shadows } from "../theme";
import { RIDE_STOPS, stopAt, type TransportVehicleType } from "../transport";
import { AppText } from "./AppText";

const KNOB = 46;
const LAST = RIDE_STOPS.length - 1;
const ICONS: Record<Exclude<TransportVehicleType, "BAJAJI">, LucideIcon> = { BODA: Motorbike, CAR: Car, XL: Bus, PREMIUM: Crown };

/** A three-wheeler: no icon set has one. */
function Bajaji({ color, size }: { color: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4.5 16H3V6.5A1.5 1.5 0 0 1 4.5 5H13a2 2 0 0 1 1.7 1L17.5 11l3 1.5a1 1 0 0 1 .5.9V16h-1" />
      <Path d="M9.5 17H15M9 5v6h8.5" />
      <Circle cx={7} cy={17} r={2.3} />
      <Circle cx={17.3} cy={17} r={2.3} />
    </Svg>
  );
}

export function RideIcon({ type, color, size }: { type: TransportVehicleType | null; color: string; size: number }) {
  if (type === "BAJAJI") return <Bajaji color={color} size={size} />;
  const Icon = type ? ICONS[type] : Footprints;
  return <Icon color={color} size={size} />;
}

/**
 * One line with six stops, from no ride to VIP. The knob is the vehicle. It moves on a
 * clear sideways slide or a touch on a name, never because the page is being scrolled.
 */
export function RideSlide({ value, onChange }: { value: TransportVehicleType | null; onChange: (value: TransportVehicleType | null) => void }) {
  const still = useReducedMotion();
  const chosen = Math.max(0, RIDE_STOPS.findIndex((stop) => stop.type === value));
  const [width, setWidth] = useState(0);
  /** The stop under the finger while sliding, null at rest. */
  const [over, setOver] = useState<number | null>(null);
  const shown = over ?? chosen;
  const place = useRef(new Animated.Value(chosen)).current;
  const live = useRef({ width, chosen, onChange, over: chosen });
  live.current = { ...live.current, width, chosen, onChange };

  const settle = (to: number, now: boolean) =>
    now ? Animated.timing(place, { toValue: to, duration: 0, useNativeDriver: true }) : Animated.spring(place, { toValue: to, speed: 18, bounciness: 4, useNativeDriver: true });

  useEffect(() => {
    if (over !== null) return;
    const move = settle(chosen, still);
    move.start();
    return () => move.stop();
    // `place` never changes; the knob rests on the chosen stop whenever nobody slides it.
  }, [chosen, over, still]);

  const slide = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      live.current.over = live.current.chosen;
      setOver(live.current.chosen);
    },
    onPanResponderMove: (_, g) => {
      const { width: wide, chosen: from } = live.current;
      if (!wide) return;
      const step = wide / RIDE_STOPS.length;
      const at = Math.min(LAST, Math.max(0, from + g.dx / step));
      place.setValue(at);
      const next = stopAt((at + 0.5) * step, wide);
      if (next !== live.current.over) {
        live.current.over = next;
        setOver(next);
      }
    },
    onPanResponderRelease: () => {
      const { over: to, chosen: from, onChange: tell } = live.current;
      if (to !== from) tell(RIDE_STOPS[to].type);
      setOver(null);
    },
    onPanResponderTerminate: () => setOver(null)
  })).current;

  const step = width / RIDE_STOPS.length;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Ride to the stay" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} {...slide.panHandlers}>
      {width ? (
        <>
          <View pointerEvents="none" style={[styles.line, { left: step / 2, width: step * LAST }]}>
            <Animated.View style={[styles.fill, { transform: [{ scaleX: place.interpolate({ inputRange: [0, LAST], outputRange: [0, 1] }) }] }]} />
          </View>
          <Animated.View pointerEvents="none" style={[styles.knob, shown > 0 && styles.on, { left: (step - KNOB) / 2, transform: [{ translateX: place.interpolate({ inputRange: [0, LAST], outputRange: [0, step * LAST] }) }] }]}>
            <RideIcon type={RIDE_STOPS[shown].type} color={shown > 0 ? colors.white : colors.mutedText} size={22} />
          </Animated.View>
        </>
      ) : null}
      <View style={styles.stops}>
        {RIDE_STOPS.map((stop, i) => (
          <Pressable key={stop.name} accessibilityRole="radio" accessibilityLabel={stop.room ? `${stop.name}, ${stop.room}` : stop.name} accessibilityState={{ checked: chosen === i }}
            onPress={() => { if (i !== chosen) onChange(stop.type); }} style={styles.stop}>
            <View style={styles.rail}><View style={[styles.dot, i <= shown && shown > 0 && styles.dotOn]} /></View>
            <AppText variant="caption" weight={shown === i ? "bold" : "regular"} tone={shown === i ? (i ? "primary" : "default") : "muted"} numberOfLines={1} maxFontSizeMultiplier={1.1}>{stop.name}</AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { position: "absolute", top: KNOB / 2 - 1.5, height: 3, borderRadius: radius.full, backgroundColor: colors.brand[100], overflow: "hidden" },
  fill: { height: 3, backgroundColor: colors.primary, transformOrigin: "left" },
  // Above the dots, under the finger.
  knob: { position: "absolute", top: 0, zIndex: 1, width: KNOB, height: KNOB, borderRadius: KNOB / 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.white, borderWidth: 2, borderColor: colors.brand[200], ...shadows.card },
  on: { backgroundColor: colors.primary, borderColor: colors.primary },
  stops: { flexDirection: "row" },
  stop: { flex: 1, alignItems: "center", gap: 6, paddingBottom: 6 },
  rail: { height: KNOB, justifyContent: "center" },
  dot: { width: 9, height: 9, borderRadius: 5, borderWidth: 2, borderColor: colors.brand[200], backgroundColor: colors.white },
  dotOn: { borderColor: colors.primary, backgroundColor: colors.primary }
});
