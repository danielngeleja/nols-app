import { CalendarRange, Moon } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, radius, spacing } from "../theme";
import { AppText } from "./AppText";
import { StayPrice } from "./DisplayPrice";

type Price = { amount: number; currency: string } | null;

/** A place let both ways: by the night or by the month, on one line with a marker that slides under the chosen one. */
export function StayWays({ monthly, onChange, night, month }: { monthly: boolean; onChange: (monthly: boolean) => void; night: Price; month: Price }) {
  const still = useReducedMotion();
  const [width, setWidth] = useState(0);
  const place = useRef(new Animated.Value(monthly ? 1 : 0)).current;
  useEffect(() => {
    const move = Animated.timing(place, { toValue: monthly ? 1 : 0, duration: still ? 0 : 280, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [monthly, place, still]);
  const ways = [
    { by: false, name: "By the night", per: "a night", price: night, Icon: Moon },
    { by: true, name: "By the month", per: "a month", price: month, Icon: CalendarRange }
  ];
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="How you stay" onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.card}>
      {ways.map(({ by, name, per, price, Icon }) => {
        const on = by === monthly;
        return (
          <Pressable key={name} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(by)} style={[styles.way, by && styles.second, on && styles.on]}>
            <View style={styles.name}>
              <Icon size={16} color={on ? colors.primary : colors.mutedText} />
              <AppText variant="label" weight={on ? "semiBold" : "regular"} tone={on ? "primary" : "muted"} numberOfLines={1} style={styles.shrink}>{name}</AppText>
            </View>
            {price ? <StayPrice amount={price.amount} currency={price.currency} showSettlementNote={false} variant="bodySmall" weight="bold" /> : null}
            <AppText variant="caption" tone="muted">{per}</AppText>
          </Pressable>
        );
      })}
      {width ? <Animated.View pointerEvents="none" style={[styles.marker, { width: width / 2, transform: [{ translateX: Animated.multiply(place, width / 2) }] }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", overflow: "hidden", borderWidth: 1, borderColor: colors.brand[100], borderRadius: radius.md, backgroundColor: colors.white },
  way: { flex: 1, minWidth: 0, minHeight: 64, justifyContent: "center", gap: 1, paddingHorizontal: spacing[3], paddingTop: spacing[2], paddingBottom: spacing[3] },
  second: { borderLeftWidth: 1, borderColor: colors.brand[100] },
  on: { backgroundColor: colors.brand[50] },
  name: { flexDirection: "row", alignItems: "center", gap: spacing[1] },
  shrink: { flexShrink: 1 },
  marker: { position: "absolute", left: 0, bottom: 0, height: 3, backgroundColor: colors.primary }
});
