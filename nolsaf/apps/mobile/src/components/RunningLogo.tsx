import { useEffect, useMemo, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { LIGHT_WIDTH, MARK_RATIO, roadPieces } from "../lib/logoRoad";
import type { Connection } from "../lib/useConnection";
import { useReducedMotion } from "../lib/useReducedMotion";
import { colors } from "../theme";
import { NolsafLogoMark } from "./NolsafLogoMark";

const ROAD = roadPieces(56);
/** Length of the light, as a share of the road. */
const TAIL = 0.17;
const END = 1 + TAIL;
/** Without internet the light gets this far. */
const STOPS_AT = 0.46;

/**
 * Our logo with a light running along it: the one loading sign of the app, the
 * same as the website's BrandMark. The light is short pieces that take turns to
 * show, because the phone can run that by itself while the app is still busy.
 */
export function RunningLogo({ width, net = "on", run = true }: { width: number; net?: Connection; run?: boolean }) {
  const still = useReducedMotion();
  const head = useRef(new Animated.Value(0)).current;
  const power = useRef(new Animated.Value(1)).current;
  const lit = run && !still;

  useEffect(() => {
    head.setValue(0);
    power.setValue(1);
    if (!lit) return;
    const flick = (toValue: number, duration: number) => Animated.timing(power, { toValue, duration, useNativeDriver: true });
    const move = Animated.loop(net === "off"
      // Like a power cut: it runs half way, flickers and goes out.
      ? Animated.sequence([
          Animated.parallel([flick(1, 0), Animated.timing(head, { toValue: STOPS_AT, duration: 1300, easing: Easing.out(Easing.quad), useNativeDriver: true })]),
          flick(0.25, 130), flick(1, 130), flick(0.15, 160), flick(0.9, 160), flick(0, 400), Animated.delay(700)
        ])
      : Animated.sequence([
          Animated.timing(head, { toValue: END, duration: net === "slow" ? 3700 : 2000, easing: Easing.linear, useNativeDriver: true }),
          Animated.delay(150)
        ]));
    move.start();
    return () => move.stop();
  }, [head, lit, net, power]);

  const pieces = useMemo(() => ROAD.map((piece) => {
    const w = (piece.length + LIGHT_WIDTH * 0.55) * width, h = LIGHT_WIDTH * width;
    return {
      box: { left: piece.x * width - w / 2, top: piece.y * width - h / 2, width: w, height: h, borderRadius: h / 2, transform: [{ rotate: `${piece.angle}deg` }] },
      // Bright as the light arrives, then fading behind it.
      opacity: head.interpolate({ inputRange: [piece.at - 0.004, piece.at, piece.at + TAIL * 0.35, piece.at + TAIL], outputRange: [0, 1, 1, 0], extrapolate: "clamp" })
    };
  }), [head, width]);

  return (
    <View style={{ width, height: width * MARK_RATIO }}>
      <NolsafLogoMark color={colors.primary} width={width} height={width * MARK_RATIO} />
      {lit ? (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: power }]}>
          {pieces.map((piece, i) => <Animated.View key={i} style={[styles.light, net === "off" && styles.noPower, piece.box, { opacity: piece.opacity }]} />)}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  light: { position: "absolute", backgroundColor: "#bdf3e3" },
  noPower: { backgroundColor: "#ffb072" }
});
