import { Building2, Clock3, House, KeyRound, type LucideIcon, ShieldCheck } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet, View } from "react-native";

import { useReducedMotion } from "../lib/useReducedMotion";
import type { StayCheck, StayFact } from "../properties/stayFacts";
import { colors } from "../theme";
import { AppText } from "./AppText";

const DOT = 38;

type Props = {
  facts: [StayFact, StayFact, StayFact];
  hotel: boolean;
  check: StayCheck;
  /** Goes to what was checked. Left out when there is no record to show. */
  onCheck?: () => void;
};

/** What it is, what you get, who checked it: three answers on one line that runs once to the seal. */
export function StayFactsLine({ facts, hotel, check, onCheck }: Props) {
  const still = useReducedMotion();
  const run = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const move = Animated.timing(run, { toValue: 1, duration: still ? 0 : 1500, delay: still ? 0 : 350, easing: Easing.inOut(Easing.cubic), useNativeDriver: true });
    move.start();
    return () => move.stop();
  }, [run, still]);
  const beat = run.interpolate({ inputRange: [0, 0.8, 0.9, 1], outputRange: [1, 1, 1.14, 1] });
  const icons: LucideIcon[] = [hotel ? Building2 : House, KeyRound, check === "pending" ? Clock3 : ShieldCheck];

  return (
    <View style={styles.row}>
      <View style={styles.line}><Animated.View style={[styles.fill, { transform: [{ scaleX: run }] }]} /></View>
      {facts.map(({ title, detail }, i) => {
        const Icon = icons[i];
        const seal = i === 2;
        const solid = seal && check !== "pending";
        const body = (
          <>
            <Animated.View style={[styles.dot, solid && styles.solid, solid && { transform: [{ scale: beat }] }]}>
              <Icon color={solid ? colors.white : colors.primary} size={18} strokeWidth={1.9} />
            </Animated.View>
            <AppText variant="bodySmall" weight="semiBold" tone={seal ? "primary" : "default"} maxFontSizeMultiplier={1.2} style={styles.title}>{title}</AppText>
            {detail ? <AppText variant="caption" tone="muted" maxFontSizeMultiplier={1.2} style={styles.center}>{detail}</AppText> : null}
          </>
        );
        return seal && onCheck ? (
          <Pressable key={i} accessibilityRole="button" accessibilityLabel={`${title} ${detail}. See what was checked`} onPress={onCheck} style={({ pressed }) => [styles.stop, pressed && styles.pressed]}>{body}</Pressable>
        ) : <View key={i} accessible style={styles.stop}>{body}</View>;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", paddingVertical: 4 },
  // From the middle of the first answer to the middle of the last.
  line: { position: "absolute", top: 4 + DOT / 2 - 1, left: "16.67%", right: "16.67%", height: 2, backgroundColor: colors.brand[100] },
  fill: { height: 2, backgroundColor: colors.primary, transformOrigin: "left" },
  stop: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 4 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: colors.brand[200], backgroundColor: colors.white },
  solid: { borderColor: colors.primary, backgroundColor: colors.primary },
  title: { marginTop: 6, textAlign: "center" },
  center: { textAlign: "center" },
  pressed: { opacity: 0.6 }
});
