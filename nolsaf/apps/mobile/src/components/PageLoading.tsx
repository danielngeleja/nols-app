import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, useWindowDimensions, View } from "react-native";

import { loadingShift } from "../lib/loadingShift";
import { MARK_RATIO } from "../lib/logoRoad";
import { CONNECTION_WORDS, useConnection } from "../lib/useConnection";
import { useReducedMotion } from "../lib/useReducedMotion";
import { AppText } from "./AppText";
import { RunningLogo } from "./RunningLogo";

const WIDTH = 38, PAD = 28, HALF = WIDTH * MARK_RATIO / 2;

/**
 * A page or a list still loading: only the running logo, always in the middle of
 * the screen, whatever stands above it. `inline` keeps it where it is written, for
 * one part of a page that is already there. `label` is read out, not shown. Words
 * appear when something is wrong. It waits a moment before it shows, so a fast load
 * never flashes, and is already in its place when it does.
 */
export function PageLoading({ label, inline }: { label: string; inline?: boolean }) {
  const net = useConnection();
  const still = useReducedMotion();
  const { height } = useWindowDimensions();
  const place = useRef<View>(null), top = useRef(0);
  const [shift, setShift] = useState(0);
  const appear = useRef(new Animated.Value(0)).current;
  const find = () => {
    if (!inline) place.current?.measureInWindow((_x, y, _w, tall) => { if (tall) setShift(loadingShift({ screen: height, logo: y + PAD + HALF, above: top.current + PAD })); });
  };
  useEffect(() => {
    const move = Animated.timing(appear, { toValue: 1, duration: 200, delay: 250, useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [appear]);
  // What stands above may still settle, or the phone may be turned.
  useEffect(() => {
    find();
    const again = setTimeout(find, 200);
    return () => clearTimeout(again);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- find reads the current place each time
  }, [height, inline]);
  const words = CONNECTION_WORDS[net] || (still ? "Loading" : "");
  return (
    <View ref={place} collapsable={false} pointerEvents="none" onLayout={({ nativeEvent }) => { top.current = nativeEvent.layout.y; find(); }} style={styles.place}>
      <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel={net === "on" ? label : words} accessibilityLiveRegion="polite" style={[styles.wrap, { opacity: appear, transform: [{ translateY: shift }] }]}>
        <RunningLogo width={WIDTH} net={net} />
        {words ? <AppText variant="label" tone="muted" style={styles.words}>{words}</AppText> : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { alignSelf: "center" },
  wrap: { alignItems: "center", gap: 14, paddingVertical: PAD },
  words: { maxWidth: 260, textAlign: "center" }
});
