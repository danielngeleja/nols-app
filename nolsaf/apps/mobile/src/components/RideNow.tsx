import { LocateFixed, MapPin, Settings } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Animated, Easing, Linking, Pressable, StyleSheet, View } from "react-native";

import type { DeviceLocation } from "../lib/location";
import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { RideRoad } from "./RideRoad";

/** Soft rings around something being looked for. Still when the phone asks for less movement. */
export function SearchPulse({ on, size, children }: { on: boolean; size: number; children: React.ReactNode }) {
  const still = useReducedMotion();
  const beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    beat.setValue(0);
    if (!on || still) return;
    const loop = Animated.loop(Animated.timing(beat, { toValue: 1, duration: 1900, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [beat, on, still]);
  const round = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={[styles.pulse, { width: size, height: size }]}>
      {on && !still ? <Animated.View pointerEvents="none" style={[styles.ring, round, { opacity: beat.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }), transform: [{ scale: beat.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }] }]} /> : null}
      <View style={[styles.core, round]}>{children}</View>
    </View>
  );
}

type Props = {
  spot: DeviceLocation | null;
  finding: boolean;
  /** Why we could not find them: location switched off, or no answer. */
  problem: "off" | "failed" | null;
  far: boolean;
  minutes: number;
  onFind: () => void;
  onChoose: () => void;
};

/** For someone who wants the ride now: one touch, and the road to the stay is drawn. */
export function RideNow({ spot, finding, problem, far, minutes, onFind, onChoose }: Props) {
  if (spot && !finding) {
    return (
      <View style={styles.found}>
        <RideRoad from={spot.address} middle={far || !minutes ? "" : `About ${minutes} min`} onChange={onFind} change="Find me again" />
        <AppText variant="label" weight={far ? "semiBold" : "regular"} tone={far ? "warning" : "muted"}>
          {far ? "We cannot drive from here to this stay. Choose Later today and the place where you arrive." : "We look for the nearest driver as soon as you pay."}
        </AppText>
      </View>
    );
  }
  const off = problem === "off";
  return (
    <View style={styles.ask}>
      <Pressable accessibilityRole="button" accessibilityLabel={finding ? "Finding you" : "Pick me up where I am"} accessibilityState={{ busy: finding }} disabled={finding} onPress={onFind} style={({ pressed }) => [styles.touch, pressed && styles.pressed]}>
        <SearchPulse on={finding} size={60}><LocateFixed color={colors.white} size={26} /></SearchPulse>
        <AppText accessibilityLiveRegion="polite" variant="bodySmall" weight="semiBold">{finding ? "Finding you" : problem ? "Try again" : "Pick me up where I am"}</AppText>
      </Pressable>
      {problem && !finding ? (
        <>
          <AppText accessibilityRole="alert" variant="label" tone="muted" style={styles.center}>{off ? "Your phone does not let us see where you are." : "We could not find where you are."}</AppText>
          <View style={styles.ways}>
            {off ? <Way Icon={Settings} name="Turn location on" onPress={() => void Linking.openSettings()} /> : null}
            <Way Icon={MapPin} name="Choose a place instead" onPress={onChoose} />
          </View>
        </>
      ) : null}
    </View>
  );
}

function Way({ Icon, name, onPress }: { Icon: typeof MapPin; name: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.way, pressed && styles.pressed]}>
      <Icon color={colors.primary} size={16} />
      <AppText variant="label" weight="semiBold" tone="primary">{name}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pulse: { alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute", backgroundColor: colors.brand[300] },
  core: { alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  found: { gap: spacing[3] },
  ask: { alignItems: "center", gap: spacing[2], paddingVertical: spacing[3] },
  touch: { alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[2] },
  pressed: { opacity: 0.6 },
  center: { textAlign: "center" },
  ways: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: spacing[2] },
  way: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing[3], borderRadius: radius.md, backgroundColor: colors.brand[50] }
});
