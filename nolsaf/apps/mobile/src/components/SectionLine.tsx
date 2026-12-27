import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

/** Ends one part of a page and names the next: a green line that draws itself once, out to the sides of the screen. */
export function SectionLine({ title, edge = 0 }: { title: string; edge?: number }) {
  const still = useReducedMotion();
  const drawn = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!width) return;
    if (still) {
      drawn.setValue(1);
      return;
    }
    const drawing = Animated.timing(drawn, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web" });
    drawing.start();
    return () => drawing.stop();
  }, [drawn, still, width]);
  return (
    <View style={[styles.root, { marginHorizontal: -edge }]}>
      <View style={[styles.start, { width: edge + 14 }]} />
      <View style={styles.dot} />
      <AppText accessibilityRole="header" variant="bodySmall" weight="bold">{title}</AppText>
      <View style={styles.dot} />
      <View style={styles.rest} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        <Animated.View style={[styles.green, { transform: [{ translateX: drawn.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  start: { height: 2, marginRight: -spacing[2], backgroundColor: colors.primary },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.card },
  rest: { flex: 1, height: 2, marginLeft: -spacing[2], backgroundColor: colors.brand[100], overflow: "hidden" },
  green: { width: "100%", height: "100%", backgroundColor: colors.primary }
});
