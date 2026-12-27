import { useEffect, useRef } from "react";
import { Animated, StyleSheet } from "react-native";

import { CONNECTION_WORDS, useConnection } from "../lib/useConnection";
import { useReducedMotion } from "../lib/useReducedMotion";
import { AppText } from "./AppText";
import { RunningLogo } from "./RunningLogo";

/**
 * A page or a list still loading: only the running logo. `label` is read out, not
 * shown. Words appear when something is wrong. It waits a moment before it shows,
 * so a fast load never flashes.
 */
export function PageLoading({ label }: { label: string }) {
  const net = useConnection();
  const still = useReducedMotion();
  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const move = Animated.timing(appear, { toValue: 1, duration: 200, delay: 250, useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [appear]);
  const words = CONNECTION_WORDS[net] || (still ? "Loading" : "");
  return (
    <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel={net === "on" ? label : words} accessibilityLiveRegion="polite" style={[styles.wrap, { opacity: appear }]}>
      <RunningLogo width={38} net={net} />
      {words ? <AppText variant="label" tone="muted" style={styles.words}>{words}</AppText> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: "center", alignItems: "center", gap: 14, paddingVertical: 28 },
  words: { maxWidth: 260, textAlign: "center" }
});
