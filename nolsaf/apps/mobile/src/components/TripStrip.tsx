import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, spacing } from "../theme";
import type { TripScene } from "../tours/tripScene";
import { GROUND, LAND, TALL, TripCar, TripHills, TripPlace, TripSky, TripWheel } from "./TripScenery";

const HIGH = 142, WHEEL = 24, CAR = 112;
/** The part of the picture that is cut away above the strip, so the road stays at its foot. */
const CUT = GROUND + 34 - HIGH;

/** The trip's own place along the top of its ticket. The car stands as far along the road as the booking is: `at` runs from 0 to 1. */
export function TripStrip({ scene, at }: { scene: TripScene; at: number }) {
  const still = useReducedMotion(), [width, setWidth] = useState(0);
  const go = useRef(new Animated.Value(0)).current;
  const long = Math.max(0, width - CAR - spacing[3] * 2);
  useEffect(() => {
    if (!width) return;
    const to = long * Math.max(0, Math.min(1, at));
    if (still) return go.setValue(to);
    const drive = Animated.timing(go, { toValue: to, duration: 900, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    drive.start();
    return () => drive.stop();
  }, [at, go, long, still, width]);
  const turn = go.interpolate({ inputRange: [0, Math.PI * WHEEL], outputRange: ["0deg", "360deg"] });
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.strip}>
      {width ? (
        <View style={styles.whole}>
          <View style={StyleSheet.absoluteFill}><TripSky width={width} /></View>
          <View style={[styles.sun, { left: width * 0.3 }]} />
          <View style={StyleSheet.absoluteFill}><TripHills width={width} /></View>
          <View style={StyleSheet.absoluteFill}><TripPlace scene={scene} width={width} /></View>
          <View style={styles.land} />
          <View style={styles.marks}>{Array.from({ length: Math.ceil(width / 46) + 1 }, (_, i) => <View key={i} style={styles.mark} />)}</View>
          <Animated.View style={[styles.car, { transform: [{ translateX: go }] }]}>
            <TripCar />
            {[15, 76].map((left) => <Animated.View key={left} style={[styles.wheel, { left, transform: [{ rotate: turn }] }]}><TripWheel /></Animated.View>)}
          </Animated.View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { height: HIGH, overflow: "hidden", backgroundColor: colors.primary },
  whole: { position: "absolute", left: 0, right: 0, top: -CUT, height: TALL },
  sun: { position: "absolute", top: CUT + 22, width: 46, height: 46, borderRadius: 23, backgroundColor: "#e3f6f1" },
  land: { position: "absolute", left: 0, right: 0, top: GROUND, bottom: 0, backgroundColor: LAND },
  marks: { position: "absolute", left: -12, top: GROUND + 22, flexDirection: "row", gap: 22 },
  mark: { width: 24, height: 3, borderRadius: 2, backgroundColor: "rgba(185,226,216,0.5)" },
  car: { position: "absolute", left: spacing[3], top: GROUND - 36, width: 170, height: 62 },
  wheel: { position: "absolute", top: 36, width: WHEEL, height: WHEEL }
});
