import { Fingerprint, ScanFace } from "lucide-react-native";
import { type ReactNode, useEffect, useRef } from "react";
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius } from "../theme";

// The icon people already know for unlocking their own phone.
const Icon = Platform.OS === "ios" ? ScanFace : Fingerprint;
const SIZE = 112;
const R = SIZE / 2 - 2;
const ROUND = 2 * Math.PI * R;
const WIRE = 34;
const DROP = 20;
/** The height of an AuthField without its message. */
const FIELD = 56;

/**
 * Sign in with a passkey: the icon alone, joined by a wire to the field under it.
 * One light goes round the icon, runs down the wire as it passes the bottom, and
 * lights the field. It goes faster while the phone is checking.
 */
export function PasskeyButton({ busy, disabled, onPress, children }: { busy: boolean; disabled: boolean; onPress: () => void; children: ReactNode }) {
  const still = useReducedMotion();
  const turn = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (still) return;
    turn.setValue(0);
    const run = Animated.loop(Animated.timing(turn, { toValue: 1, duration: busy ? 1100 : 5000, easing: Easing.linear, useNativeDriver: true }));
    run.start();
    return () => run.stop();
  }, [busy, still, turn]);

  // The front of the light is at the bottom of the ring when a turn is 5% done.
  const drop = turn.interpolate({ inputRange: [0.05, 0.3], outputRange: [-DROP, WIRE], extrapolate: "clamp" });
  const glow = turn.interpolate({ inputRange: [0.24, 0.34, 0.75], outputRange: [0, 1, 0], extrapolate: "clamp" });

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Continue with passkey"
        accessibilityHint="Uses Face ID or your fingerprint. No password needed."
        accessibilityState={{ busy, disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.box, pressed && styles.pressed, disabled && !busy && styles.off]}
      >
        <Animated.View pointerEvents="none" style={[styles.ring, { transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }]}>
          <Svg width={SIZE} height={SIZE}>
            <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={colors.brand[100]} strokeWidth={2} fill="none" />
            <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={colors.primary} strokeWidth={2.5} strokeLinecap="round" strokeDasharray={[ROUND * 0.2, ROUND * 0.8]} fill="none" />
          </Svg>
        </Animated.View>
        <View style={styles.face}><Icon color={colors.primary} size={50} strokeWidth={1.6} /></View>
      </Pressable>
      <View pointerEvents="none" style={styles.wire}>
        <Animated.View style={[styles.drop, { transform: [{ translateY: drop }] }]} />
      </View>
      <View>
        {children}
        <Animated.View pointerEvents="none" style={[styles.glow, { opacity: glow }]} />
        <View pointerEvents="none" style={styles.joint} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: "center", width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute", left: 0, top: 0, width: SIZE, height: SIZE },
  face: { width: SIZE - 18, height: SIZE - 18, borderRadius: SIZE / 2, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand[50] },
  wire: { alignSelf: "center", width: 2, height: WIRE, marginTop: -1, overflow: "hidden", backgroundColor: colors.brand[200] },
  drop: { width: 2, height: DROP, backgroundColor: colors.primary },
  glow: { position: "absolute", left: 0, right: 0, top: 0, height: FIELD, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.primary },
  joint: { position: "absolute", top: -4, alignSelf: "center", width: 9, height: 9, borderRadius: 5, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.white },
  pressed: { transform: [{ scale: 0.96 }] },
  off: { opacity: 0.5 }
});
