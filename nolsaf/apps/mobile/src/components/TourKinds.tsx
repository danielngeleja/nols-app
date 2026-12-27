import { Binoculars, Building2, Compass, Footprints, type LucideIcon, Mountain, Sparkles, UsersRound, Wallet, Waves } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import { colors, spacing } from "../theme";
import { AppText } from "./AppText";

const ICONS: Array<[RegExp, LucideIcon]> = [
  [/safari|wildlife|park|game/i, Binoculars], [/beach|marine|island|ocean|div/i, Waves], [/mountain|climb|trek/i, Mountain], [/hik|walk/i, Footprints],
  [/budget/i, Wallet], [/city|urban/i, Building2], [/cultur|heritage|histor/i, UsersRound], [/luxury|honeymoon|premium/i, Sparkles]
];
const iconOf = (kind: string) => ICONS.find(([words]) => words.test(kind))?.[1] ?? Compass;

/** The kinds of tour on one line. The green under the chosen kind slides from one to the next. */
export function TourKinds({ kinds, chosen, onChoose }: { kinds: string[]; chosen: string; onChoose: (kind: string) => void }) {
  const still = useReducedMotion();
  const scroll = useRef<ScrollView>(null);
  const left = useRef(new Animated.Value(0)).current;
  const wide = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  const [spots, setSpots] = useState<Record<string, { x: number; width: number }>>({});
  const spot = spots[chosen];

  useEffect(() => {
    if (!spot) return;
    const duration = still || !placed.current ? 0 : 280;
    placed.current = true;
    const to = (value: Animated.Value, toValue: number) => Animated.timing(value, { toValue, duration, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    const move = Animated.parallel([to(left, spot.x), to(wide, spot.width)]);
    move.start();
    scroll.current?.scrollTo({ x: Math.max(0, spot.x - 72), animated: duration > 0 });
    return () => move.stop();
  }, [left, spot, still, wide]);

  return (
    <View style={styles.box}>
      <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {["All", ...kinds].map((kind) => {
          const Icon = iconOf(kind);
          const on = kind === chosen;
          return (
            <Pressable key={kind} accessibilityRole="tab" accessibilityLabel={kind === "All" ? "All tours" : kind} accessibilityState={{ selected: on }} onPress={() => onChoose(kind)}
              onLayout={(event) => {
                const { x, width } = event.nativeEvent.layout;
                setSpots((now) => now[kind]?.x === x && now[kind]?.width === width ? now : { ...now, [kind]: { x, width } });
              }}
              style={({ pressed }) => [styles.kind, pressed && styles.pressed]}>
              <Icon color={on ? colors.primary : colors.mutedText} size={18} />
              <AppText variant="label" weight={on ? "bold" : "regular"} tone={on ? "primary" : "muted"} numberOfLines={1}>{kind}</AppText>
            </Pressable>
          );
        })}
        <Animated.View pointerEvents="none" style={[styles.under, { left, width: wide }]} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderBottomWidth: 1, borderColor: colors.brand[100] },
  row: { paddingHorizontal: spacing[4], gap: spacing[5] },
  kind: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 7 },
  pressed: { opacity: 0.6 },
  under: { position: "absolute", bottom: 0, height: 2, backgroundColor: colors.primary }
});
